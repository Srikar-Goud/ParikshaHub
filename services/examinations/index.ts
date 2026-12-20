import {
  app,
  db,
  auth,
  allow,
  limit,
  fail,
  sign,
} from "../../packages/core/runtime.js";
import { portrait } from "../../packages/core/photo.js";
import { get, put } from "../../packages/core/storage.js";
import { emit, type Handler } from "../../packages/core/events.js";
import { plan } from "./plan.js";
import { z } from "zod";
import { randomUUID } from "node:crypto";
const admin = allow("admin");
export const roster: Handler = async (tx, e) => {
  const data = z
    .object({
      id: z.uuid(),
      name: z.string(),
      dob: z.iso.date(),
      districts: z.array(z.string()).length(3),
      at: z.coerce.date(),
      ground: z.boolean(),
      scribe: z.boolean(),
    })
    .parse(e.data);
  await tx.entrant.create({ data: { ...data, photo: "photos/" + data.id } });
};
export const allocate: Handler = async (tx, e) => {
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(324)`;
  const seats = await tx.seat.findMany();
  const taken = new Set(seats.map((s) => s.holder));
  const people = (await tx.entrant.findMany()).filter((p) => !taken.has(p.id));
  const { assigned, missing } = plan(people, seats);
  if (!missing.length)
    for (const [id, s] of assigned) {
      await tx.seat.update({ where: { id: s.id }, data: { holder: id } });
      const card = await tx.card.create({
        data: { id: randomUUID(), candidate: id, revision: 1 },
      });
      await emit(
        tx,
        "CardRequested",
        card.id,
        e.correlation,
        { candidate: id },
        e.id,
      );
      const p = await tx.entrant.findUniqueOrThrow({ where: { id } });
      await emit(
        tx,
        "Seated",
        id,
        e.correlation,
        { shift: s.shift, dob: p.dob },
        e.id,
      );
    }
  const status = missing.length
    ? "Add compatible seats for " +
      missing
        .map(
          (p) =>
            p.id +
            " " +
            p.districts.join("/") +
            (p.scribe ? " scribe" : p.ground ? " ground" : ""),
        )
        .join(", ")
    : "complete";
  await tx.allocation.update({ where: { id: e.aggregate }, data: { status } });
};
export function examinations() {
  app.post("/centres", auth, admin, async (req, res) => {
    const count = z.number().int().min(0).max(1200);
    const { centre, district, shift, capacity, ground, scribe } = z
      .object({
        centre: z.string().regex(/^[\w -]{1,60}$/),
        district: z.string().min(1),
        shift: z.number().int().min(1).max(3),
        capacity: count.min(1),
        ground: count,
        scribe: count,
      })
      .parse(req.body);
    if (ground > capacity || scribe > ground)
      fail(400, "Require scribe ≤ ground ≤ capacity");
    res.json(
      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(324)`;
        if (await tx.closedCentre.findUnique({ where: { centre } }))
          fail(409, "Centre closed");
        return tx.seat.createMany({
          data: Array.from({ length: capacity }, (_, i) => ({
            id: [centre, shift, i].join("/"),
            district,
            centre,
            shift,
            ground: i < ground,
            scribe: i < scribe,
          })),
        });
      }),
    );
  });
  app.post("/cancel", auth, admin, async (req, res) => {
    const centre = z.string().min(1).max(60).parse(req.body.centre);
    const id = randomUUID();
    await db.$transaction(async (tx) => {
      await tx.allocation.create({ data: { id, status: "queued" } });
      await emit(tx, "CancelCentre", id, res.locals.trace, { centre });
    });
    res.json({ id });
  });
  app.post("/allocate", auth, admin, async (req, res) => {
    const id = randomUUID();
    await db.$transaction(async (tx) => {
      await tx.allocation.create({ data: { id, status: "queued" } });
      await emit(tx, "Allocate", id, res.locals.trace);
    });
    res.json({ id });
  });
  app.get("/allocation", auth, admin, async (req, res) =>
    res.json({
      jobs: await db.allocation.findMany(),
      seats: await db.seat.findMany({ orderBy: { id: "asc" } }),
      cards: await db.card.findMany({
        distinct: ["candidate"],
        orderBy: { revision: "desc" },
      }),
      roster: await db.entrant.count(),
    }),
  );
  app.post("/photo", auth, allow("candidate"), async (req, res) => {
    const candidate = res.locals.id;
    const id = randomUUID();
    const photo = "photos/" + id;
    await put(photo, portrait(req.body.photo));
    res.json(
      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Entrant" WHERE id=${candidate} FOR UPDATE`;
        const previous = await tx.card.findFirst({
          where: { candidate },
          orderBy: { revision: "desc" },
        });
        if (!previous) fail(409, "No existing card");
        const revision = previous.revision + 1;
        await tx.entrant.update({ where: { id: candidate }, data: { photo } });
        const card = await tx.card.create({
          data: { candidate, id, revision },
        });
        await emit(
          tx,
          "PhotoReplaced",
          id,
          res.locals.trace,
          { candidate, photo },
          res.locals.trace,
          revision,
        );
        return card;
      }),
    );
  });
  app.get("/card", auth, allow("candidate"), async (req, res) => {
    const candidate = res.locals.id;
    const card = await db.card.findFirst({
      where: { candidate },
      orderBy: { revision: "desc" },
    });
    if (req.query.download) {
      if (!card?.ready) fail(409, "Card pending");
      res
        .type("pdf")
        .set("Cache-Control", "no-store")
        .send(await get("cards/" + card.id));
    } else res.json(card);
  });
  app.get("/verify/:code", limit, async (req, res) => {
    const code = z.string().parse(req.params.code);
    const [id, signature] = code.split(".");
    const card = await db.card.findUnique({ where: { id } });
    const current =
      card &&
      (await db.card.findFirst({
        where: { candidate: card.candidate },
        orderBy: { revision: "desc" },
      }));
    res.set("Cache-Control", "no-store").json({
      valid:
        !!card?.ready && current?.id === id && signature === sign("qr:" + id),
    });
  });
}
