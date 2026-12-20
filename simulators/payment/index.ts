import {
  app,
  db,
  signed,
  auth,
  allow,
  internal,
  cache,
} from "../../packages/core/runtime.js";
import { z } from "zod";
const operation = z.object({ id: z.uuid() });
export function gateway() {
  app.post("/objection", signed, async (req, res) => {
    const { id, refund } = operation
      .extend({ refund: z.boolean() })
      .parse(req.body);
    if (refund)
      await db.charge.findUniqueOrThrow({
        where: { id: "fee:" + id, amount: 100 },
      });
    const key = (refund ? "refund:" : "fee:") + id;
    res.json(
      await db.charge.upsert({
        where: { id: key },
        create: { id: key, amount: refund ? -100 : 100 },
        update: {},
      }),
    );
  });
  app.post("/charge", signed, async (req, res) => {
    const { id, trace } = operation.extend({ trace: z.uuid() }).parse(req.body);
    const charge = await db.charge.upsert({
      where: { id },
      create: { id, amount: 500 },
      update: {},
    });
    const mode = await cache.get("mode:" + id);
    if (mode === "timeout") return;
    res.json(charge);
    if (!mode)
      await internal("applications", "/callback", {
        id,
        trace,
        status: "paid",
        observed: charge.created.toISOString(),
      });
  });
  app.post("/status", signed, async (req, res) => {
    const { id } = operation.parse(req.body);
    res.json({ paid: !!(await db.charge.findUnique({ where: { id } })) });
  });
  app.post("/simulate", auth, allow("admin"), async (req, res) => {
    const { id, mode, seconds, trace } = operation
      .extend({
        mode: z.enum(["timeout", "delay", "paid", "failed"]),
        seconds: z.number().int().nonnegative().default(0),
        trace: z.uuid(),
      })
      .parse(req.body);
    if (mode === "timeout" || mode === "delay")
      await cache.set("mode:" + id, mode, { EX: 7200 });
    else {
      const charge = await db.charge.findUniqueOrThrow({ where: { id } });
      await internal("applications", "/callback", {
        id,
        trace,
        status: mode,
        observed: new Date(+charge.created + seconds * 1000).toISOString(),
      });
    }
    res.json({ ok: true });
  });
}
