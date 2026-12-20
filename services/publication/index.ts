import { schedule } from "../../workers/notifications.js";
import {
  app,
  auth,
  allow,
  cache,
  db,
  fail,
} from "../../packages/core/runtime.js";
import type { Handler } from "../../packages/core/events.js";
import { z } from "zod";
const moments = z.object({ mean: z.number(), sd: z.number().nonnegative() });
const row = z.object({
  candidate: z.uuid(),
  digest: z.string(),
  rank: z.number().int().positive(),
  raw: z.number(),
  wrong: z.number(),
  marks: z.number(),
  breakdown: z.string().length(150),
  shift: z.number(),
});
export const results: Handler = async (tx, e) => {
  const { results, final, all, shifts, keys } = z
    .object({
      results: z.array(row).nonempty(),
      final: z.boolean(),
      all: moments,
      shifts: z.array(moments).length(3),
      keys: z.array(z.array(z.string()).length(150)).length(3),
    })
    .parse(e.data);
  const version = e.version;
  await tx.revision.create({
    data: { version, final, stats: { all, shifts, keys } },
  });
  await tx.result.createMany({
    data: results.map((detail) => ({
      candidate: detail.candidate,
      version,
      detail,
    })),
  });
};
export function publication(now = () => new Date()) {
  app.get("/revisions", auth, allow("admin"), async (req, res) => {
    res.json(
      await db.revision.findMany({
        select: {
          version: true,
          final: true,
          at: true,
          reason: true,
          _count: true,
        },
        orderBy: { version: "desc" },
      }),
    );
  });
  app.post("/publish", auth, allow("admin"), async (req, res) => {
    const { version, at, reason } = z
      .object({
        version: z.number().int(),
        at: z.iso.datetime(),
        reason: z.string().trim().min(3).max(300),
      })
      .parse(req.body);
    await db.$transaction(
      async (tx) => {
        const changed = await tx.revision.updateMany({
          where: { version, final: true, at: null },
          data: { at, reason },
        });
        if (!changed.count) fail(409, "Requires an unscheduled final revision");
        const people = await tx.result.findMany({
          where: { version },
          select: { candidate: true },
        });
        for (const { candidate } of people)
          await schedule(
            tx,
            version,
            candidate,
            "sms",
            new Date(at),
            res.locals.trace,
            res.locals.trace,
          );
        await schedule(
          tx,
          version,
          "board",
          "department",
          new Date(at),
          res.locals.trace,
          res.locals.trace,
        );
      },
      { timeout: 30000 },
    );
    res.json({ version, at });
  });
  app.get("/notifications", auth, allow("admin"), async (req, res) =>
    res.json(await db.dispatch.findMany({ orderBy: { version: "desc" } })),
  );
  app.get("/result", auth, allow("candidate"), async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const current = await db.revision.findFirst({
      where: { at: { lte: now() }, final: true },
      orderBy: { version: "desc" },
      select: { version: true, reason: true, at: true },
    });
    if (!current) return res.json(null);
    const candidate = res.locals.id;
    const key = "result:" + current.version + ":" + candidate;
    const cached = cache.isReady && (await cache.get(key));
    if (cached) return res.set("X-Cache", "HIT").json(JSON.parse(cached));
    const history = await db.result.findMany({
      where: {
        candidate,
        version: { lte: current.version },
        revision: { OR: [{ final: false }, { at: { lte: now() } }] },
      },
      include: { revision: true },
      orderBy: { version: "desc" },
    });
    if (history[0]?.version !== current.version) return res.json(null);
    const response = {
      ...current,
      history: history.map((h) => ({
        ...row.parse(h.detail),
        version: h.version,
        reason: h.revision.reason,
        stats: h.revision.stats,
        final: h.revision.final,
      })),
      selected:
        row.parse(history[0].detail).rank <= Number(process.env.POSTS ?? 3200),
    };
    if (cache.isReady)
      await cache.set(key, JSON.stringify(response), { EX: 300 });
    res.set("X-Cache", "MISS").json(response);
  });
}
