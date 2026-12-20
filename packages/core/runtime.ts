import { PrismaClient } from "@prisma/client";
import express, {
  type RequestHandler,
  type ErrorRequestHandler,
} from "express";
import { readFileSync } from "node:fs";
import { createHmac, timingSafeEqual, randomUUID } from "node:crypto";
import { z } from "zod";
import pino from "pino";
import { createClient } from "redis";
export const cfg = z
  .object({
    ROLE: z.string(),
    DATABASE_URL: z.string().url(),
    SECRET_FILE: z.string(),
  })
  .parse(process.env);
export const secret = readFileSync(cfg.SECRET_FILE, "utf8").trim();
export const db = new PrismaClient();
export const log = pino({
  base: { service: cfg.ROLE },
  redact: ["password", "authorization", "data", "email"],
});
export const cache = createClient({
  url: process.env.REDIS_URL ?? "redis://redis",
});
cache.on("error", () => log.warn("cache unavailable"));
export function sign(data: string) {
  return createHmac("sha256", secret).update(data).digest("hex");
}
export function valid(data: string, sig = "") {
  return (
    /^[a-f0-9]{64}$/.test(sig) &&
    timingSafeEqual(Buffer.from(sign(data)), Buffer.from(sig))
  );
}
export function token(id: string, role: string) {
  const value = [id, role, Date.now() + 3600000].join(".");
  return value + "." + sign(value);
}
export const auth: RequestHandler = (req, res, next) => {
  const [id, role, expiry, sig] = (req.get("authorization") ?? "")
    .replace(/^Bearer /, "")
    .split(".");
  if (
    !valid([id, role, expiry].join("."), sig) ||
    !(Number(expiry) > Date.now())
  )
    return res.status(401).json({ error: "Sign in again" });
  Object.assign(res.locals, { id, role });
  next();
};
export const allow =
  (...roles: string[]): RequestHandler =>
  (req, res, next) =>
    roles.includes(res.locals.role)
      ? next()
      : res.status(403).json({ error: "Forbidden" });
export const limit: RequestHandler = async (req, res, next) => {
  const key = "rate:" + req.ip + ":" + Math.floor(Date.now() / 60000);
  const n = await cache.incr(key);
  if (n === 1) await cache.expire(key, 65);
  if (n > 120) return res.status(429).json({ error: "Try again next minute" });
  next();
};
export const app = express();
app.use(
  (req, res, next) => {
    res.locals.trace =
      z.uuid().safeParse(req.get("x-correlation-id")).data ?? randomUUID();
    res.set("X-Correlation-ID", res.locals.trace);
    next();
  },
  express.json({ limit: "2mb" }),
);
app.get("/health", async (req, res) => {
  await db.$queryRaw`SELECT 1`;
  res.json({ ok: true });
});
export const errors: ErrorRequestHandler = (err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status =
    err instanceof z.ZodError
      ? 400
      : err.code === "P2002"
        ? 409
        : err.code === "P2025"
          ? 404
          : (err.status ?? 500);
  log.warn(
    { status, trace: res.locals.trace, code: err.code },
    "request failed",
  );
  res.status(status).json({
    error:
      err instanceof z.ZodError
        ? err.issues.map((i) => i.path.join(".") + " " + i.message).join(", ")
        : status === 409
          ? "Already exists"
          : status === 404
            ? "Record missing"
            : err.status
              ? err.message
              : "Service error",
    trace: res.locals.trace,
  });
};
export function fail(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}
export const endpoint = (name: string) =>
  process.env[name.toUpperCase() + "_URL"] ?? "http://" + name + ":3000";
export async function internal(name: string, path: string, body: unknown) {
  const data = JSON.stringify(body);
  const r = await fetch(endpoint(name) + path, {
    method: "POST",
    body: data,
    headers: {
      "content-type": "application/json",
      "x-signature": sign(path + data),
    },
    signal: AbortSignal.timeout(2000),
  });
  if (!r.ok) fail(502, "Upstream failed");
  return r.json();
}
export const signed: RequestHandler = (req, res, next) =>
  valid(req.path + JSON.stringify(req.body), req.get("x-signature"))
    ? next()
    : res.sendStatus(403);
