import { put } from "../../packages/core/storage.js";
import { portrait } from "../../packages/core/photo.js";
import { randomUUID } from "node:crypto";
import {
  app,
  db,
  auth,
  allow,
  limit,
  token,
  sign,
  fail,
  signed,
  internal,
} from "../../packages/core/runtime.js";
import { emit, type Handler, type Tx } from "../../packages/core/events.js";
import { scrypt, randomBytes, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
const derive = promisify(scrypt);
const login = z.object({
  email: z.email().toLowerCase(),
  password: z.string().min(10).max(100),
});
export const preferences = z.object({
  districts: z
    .array(z.string().trim().min(1).max(40))
    .length(3)
    .refine((x) => new Set(x).size === 3),
  ground: z.boolean(),
  scribe: z.boolean(),
});
async function eligible(tx: Tx, id: string, trace: string, cause?: string) {
  const { name, dob } = await tx.account.findUniqueOrThrow({ where: { id } });
  const a = await tx.application.findUniqueOrThrow({ where: { id } });
  await emit(
    tx,
    "Eligible",
    id,
    trace,
    { ...a, at: a.at.toISOString(), name, dob },
    cause,
  );
}
async function reconcile(tx: Tx, id: string, trace: string, cause?: string) {
  const status = z
    .object({ paid: z.boolean() })
    .parse(await internal("gateway", "/status", { id }));
  if (!status.paid) return;
  const update = await tx.application.updateMany({
    where: { id, status: "pending" },
    data: { status: "paid" },
  });
  if (update.count) await eligible(tx, id, trace, cause);
}
export const payment: Handler = async (tx, e) => {
  const id = z.uuid().parse(e.aggregate);
  try {
    await internal("gateway", "/charge", { id, trace: e.correlation });
  } catch {
    await reconcile(tx, id, e.correlation, e.id);
    if (
      (await tx.application.findUniqueOrThrow({ where: { id } })).status ===
      "pending"
    )
      throw Error("Payment uncertain");
    return;
  }
  await reconcile(tx, id, e.correlation, e.id);
};
export function applications() {
  app.post("/register", limit, async (req, res) => {
    const { password, ...fields } = login
      .extend({ name: z.string().trim().min(1).max(80), dob: z.iso.date() })
      .parse(req.body);
    const salt = randomBytes(16).toString("hex");
    const hash =
      salt +
      ":" +
      ((await derive(password, salt, 64)) as Buffer).toString("hex");
    const id = randomUUID();
    if (req.body.photo) await put("photos/" + id, portrait(req.body.photo));
    await db.account.create({ data: { ...fields, hash, id } });
    res
      .status(201)
      .json({ id, token: token(id, "candidate"), role: "candidate" });
  });
  app.post("/login", limit, async (req, res) => {
    const { email, password } = login.parse(req.body);
    for (const role of ["admin", "hub"]) {
      if (
        email === role + "@demo.test" &&
        password === sign("demo:" + role).slice(0, 16)
      )
        return res.json({ id: role, role, token: token(role, role) });
    }
    const a = await db.account.findUnique({ where: { email } });
    const [salt, key] = a?.hash.split(":") ?? ["missing", "00".repeat(64)];
    if (
      !timingSafeEqual(
        (await derive(password, salt, 64)) as Buffer,
        Buffer.from(key, "hex"),
      ) ||
      !a
    )
      fail(401, "Invalid login");
    res.json({ id: a.id, role: "candidate", token: token(a.id, "candidate") });
  });
  app.post("/callback", signed, async (req, res) => {
    const { id, status, observed, trace } = z
      .object({
        id: z.uuid(),
        trace: z.uuid(),
        status: z.enum(["paid", "failed"]),
        observed: z.iso.datetime(),
      })
      .parse(req.body);
    await db.$transaction(async (tx) => {
      await tx.callback.create({ data: { operation: id, status, observed } });
      await reconcile(tx, id, trace);
    });
    res.json({ ok: true });
  });
  app.post("/waive/:id", auth, allow("admin"), async (req, res) => {
    await db.account.update({
      where: { id: z.uuid().parse(req.params.id) },
      data: { waiver: true },
    });
    res.json({ ok: true });
  });
  app.post("/apply", auth, allow("candidate"), async (req, res) => {
    const { id, trace } = res.locals;
    const fields = preferences.parse(req.body);
    res.json(
      await db.$transaction(async (tx) => {
        const { waiver } = await tx.account.findUniqueOrThrow({
          where: { id },
        });
        const a = await tx.application.create({
          data: {
            id,
            ...fields,
            ground: fields.ground || fields.scribe,
            status: waiver ? "waived" : "pending",
          },
        });
        if (waiver) await eligible(tx, id, trace);
        else await emit(tx, "ChargeRequested", id, trace, { amount: 500 });
        return a;
      }),
    );
  });
  app.get("/application/:id", auth, async (req, res) => {
    if (req.params.id !== res.locals.id && res.locals.role !== "admin")
      fail(403, "Forbidden");
    res.json(
      await db.application.findUnique({
        where: { id: z.uuid().parse(req.params.id) },
      }),
    );
  });
  app.get("/applications", auth, allow("admin"), async (req, res) =>
    res.json(await db.application.findMany()),
  );
  app.post("/reconcile/:id", auth, allow("admin"), async (req, res) => {
    await db.$transaction((tx) =>
      reconcile(tx, z.uuid().parse(req.params.id), res.locals.trace),
    );
    res.json({ ok: true });
  });
}
