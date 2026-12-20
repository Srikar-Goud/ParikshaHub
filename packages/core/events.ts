import { connect } from "amqplib";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { db, log, cfg, app, auth, allow } from "./runtime.js";
import { setTimeout as sleep } from "node:timers/promises";
export type Tx = Prisma.TransactionClient;
const routes: Record<string, string> = {
  ChargeRequested: "payments",
  Eligible: "roster",
  Uploaded: "ingest",
  Notify: "notify",
  DepartmentDue: "department",
  Score: "score",
  Scored: "results",
  Allocate: "allocation",
  CardRequested: "cards",
  PhotoReplaced: "urgent",
  CardMoved: "urgent",
  CancelCentre: "allocation",
  MoveReady: "move",
  ObjectionFee: "finance",
  RefundDue: "finance",
  Seated: "seated",
};
const schema = z.object({
  id: z.uuid(),
  type: z.string(),
  aggregate: z.string(),
  correlation: z.string(),
  cause: z.string(),
  version: z.number().int(),
  schema: z.literal(1),
  producer: z.string(),
  at: z.iso.datetime(),
  data: z.record(z.string(), z.unknown()),
});
export type Event = z.infer<typeof schema>;
export function emit(
  tx: Tx,
  type: string,
  aggregate: string,
  correlation: string,
  data: Prisma.InputJsonObject = {},
  cause = correlation,
  version = 1,
  at = new Date(),
) {
  if (!routes[type]) throw Error("Unknown route");
  return tx.outbox.create({
    data: { type, aggregate, correlation, cause, version, data, at },
  });
}
export type Handler = (tx: Tx, event: Event) => Promise<void>;
const boot = randomUUID();
export async function startBus(handlers: Record<string, Handler>) {
  app.get("/events", auth, allow("admin"), async (req, res) => {
    const correlation = req.query.trace
      ? z.uuid().parse(req.query.trace)
      : undefined;
    const where = { correlation };
    const [sent, received] = await Promise.all([
      db.outbox.findMany({
        where,
        orderBy: { at: "desc" },
        take: 100,
        select: {
          id: true,
          type: true,
          at: true,
          correlation: true,
          cause: true,
          sent: true,
        },
      }),
      db.delivery.findMany({ where, orderBy: { at: "desc" }, take: 100 }),
    ]);
    res.json(
      [
        ...sent.map((e) => ({
          ...e,
          producer: cfg.ROLE,
          state: e.sent ? "confirmed" : "pending",
        })),
        ...received.map((e) => ({ ...e, id: e.event })),
      ].sort((a, b) => +b.at - +a.at),
    );
  });
  const conn = await connect(process.env.AMQP_URL ?? "amqp://rabbit");
  conn.on("close", () => process.exit(1));
  const pub = await conn.createConfirmChannel();
  for (const q of new Set(Object.values(routes))) {
    await pub.assertQueue(q, { durable: true });
    await pub.assertQueue(q + ".dead", { durable: true });
  }
  async function send(q: string, body: Buffer, attempt = 0) {
    await new Promise<void>((resolve, reject) =>
      pub.sendToQueue(
        q,
        body,
        { persistent: true, headers: { attempt } },
        (e: Error | null) => (e ? reject(e) : resolve()),
      ),
    );
  }
  for (const [q, handle] of Object.entries(handlers)) {
    const channel = await conn.createChannel();
    await channel.prefetch(1);
    await channel.consume(q, async (msg) => {
      if (!msg) return;
      const attempt = Number(msg.properties.headers?.attempt ?? 0);
      let delivery: string | undefined;
      try {
        const e = schema.parse(JSON.parse(msg.content.toString()));
        if (routes[e.type] !== q) throw Error("Route mismatch");
        const previous = await db.delivery.count({ where: { event: e.id } });
        const record = await db.delivery.create({
          data: {
            event: e.id,
            producer: e.producer,
            consumer: cfg.ROLE,
            correlation: e.correlation,
            cause: e.cause,
            type: e.type,
            boot,
            redelivered: msg.fields.redelivered,
            attempt: previous + 1,
            state: "started",
            summary: {
              version: e.version,
              fields: Object.keys(e.data),
              queue: q,
            },
          },
        });
        delivery = record.id;
        await db.$transaction(
          async (tx) => {
            const inserted = await tx.inbox.createMany({
              data: [{ id: e.id }],
              skipDuplicates: true,
            });
            if (inserted.count) await handle(tx, e);
            await tx.delivery.update({
              where: { id: record.id },
              data: { state: inserted.count ? "committed" : "duplicate" },
            });
          },
          { timeout: 60000 },
        );
        log.info(
          { queue: q, attempt, trace: e.correlation, event: e.id },
          "committed",
        );
      } catch (error) {
        if (delivery)
          await db.delivery.update({
            where: { id: delivery },
            data: {
              state: attempt < 4 ? "retry" : "dead",
              reason: error instanceof Error ? error.name : "Error",
            },
          });
        log.error(
          {
            queue: q,
            attempt,
            reason: error instanceof Error ? error.name : "error",
          },
          "processing failed",
        );
        if (attempt < 4) await sleep(250 * 2 ** attempt);
        await send(attempt < 4 ? q : q + ".dead", msg.content, attempt + 1);
      }
      channel.ack(msg);
    });
  }
  async function relay() {
    while (true) {
      const urgent =
        cfg.ROLE === "examinations" &&
        (await db.outbox.findFirst({
          where: { sent: false, type: { in: ["PhotoReplaced", "CardMoved"] } },
        }));
      const rows = urgent
        ? [urgent]
        : await db.outbox.findMany({
            where: { sent: false, at: { lte: new Date() } },
            orderBy: { at: "asc" },
            take: 50,
          });
      for (const { sent, ...row } of rows) {
        if (sent) continue;
        await send(
          routes[row.type],
          Buffer.from(
            JSON.stringify({ ...row, schema: 1, producer: cfg.ROLE }),
          ),
        );
        await db.outbox.update({ where: { id: row.id }, data: { sent: true } });
      }
      if (!rows.length) await sleep(150);
    }
  }
  if (!Object.keys(handlers).length || cfg.ROLE === "publication") void relay();
}
