import {
  app,
  db,
  signed,
  cache,
  allow,
  auth,
  fail,
} from "../../packages/core/runtime.js";
import { z } from "zod";
const envelope = z.object({
  id: z.string().min(1),
  version: z.number().int().positive(),
  target: z.string(),
});
// Redis server time keeps the rolling limit shared across replicas.
const reserve = `
local t=redis.call('TIME')
local ms=tonumber(t[1])*1000+math.floor(tonumber(t[2])/1000)
redis.call('ZREMRANGEBYSCORE',KEYS[1],'-inf',ms-1000)
if redis.call('ZCARD',KEYS[1])>=100 then return 0 end
redis.call('ZADD',KEYS[1],ms,ARGV[1])
redis.call('PEXPIRE',KEYS[1],2000)
return 1`;
export function channels() {
  app.post("/failures", auth, allow("admin"), async (req, res) => {
    const { seconds, dropEvery } = z
      .object({
        seconds: z.number().int().min(0).max(86400),
        dropEvery: z.number().int().positive(),
      })
      .parse(req.body);
    await cache.set("department:until", String(Date.now() + seconds * 1000));
    await cache.set("sms:interval", String(dropEvery));
    res.json({ ok: true });
  });
  app.post("/department", signed, async (req, res) => {
    const message = envelope
      .extend({ reason: z.string(), selected: z.array(z.uuid()) })
      .parse(req.body);
    if (Date.now() < Number(await cache.get("department:until")))
      fail(503, "Department offline");
    const receipt = await db.receipt.upsert({
      where: { id: message.id },
      create: {
        id: message.id,
        channel: "department",
        status: "delivered",
        message,
      },
      update: {},
    });
    res.json({ id: receipt.id, status: receipt.status });
  });
  app.post("/notify", signed, async (req, res) => {
    const message = envelope
      .extend({
        target: z.uuid(),
        subject: z.string(),
        channel: z.enum(["sms", "whatsapp"]),
      })
      .parse(req.body);
    const { id, channel } = message;
    if (!(await db.receipt.findUnique({ where: { id } }))) {
      let dropped = false;
      if (channel === "sms") {
        if (
          !(await cache.eval(reserve, {
            keys: ["sms:window"],
            arguments: [id],
          }))
        )
          fail(429, "SMS limit reached");
        dropped =
          (await cache.incr("sms:sequence")) %
            Number((await cache.get("sms:interval")) ?? 50) ===
          0;
      }
      await db.receipt.upsert({
        where: { id },
        create: {
          id,
          channel,
          message,
          status: dropped ? "unknown" : "delivered",
        },
        update: {},
      });
    }
    res.json({ id, status: "accepted" });
  });
  app.post("/receipt", signed, async (req, res) => {
    const id = z.string().parse(req.body.id);
    const record = await db.receipt.findUniqueOrThrow({ where: { id } });
    res.json({
      id,
      status:
        record.channel === "whatsapp" && Date.now() - +record.received < 500
          ? "pending"
          : record.status,
    });
  });
}
