import { app, auth, allow, db, fail } from "../../packages/core/runtime.js";
import { emit, type Handler } from "../../packages/core/events.js";
import { digest, decode } from "../../packages/core/sheet.js";
import { get, put } from "../../packages/core/storage.js";
import { z } from "zod";
const hash = z.string().regex(/^[a-f0-9]{64}$/);
export function uploads() {
  app.post("/review/:id", auth, allow("admin"), async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const reason = z.string().trim().min(5).max(500).parse(req.body.reason);
    await db.$transaction(async (tx) => {
      const changed = await tx.upload.updateMany({
        where: { id, status: { startsWith: "review:" } },
        data: { status: "reviewed" },
      });
      if (!changed.count) fail(409, "Upload is not awaiting review");
      await tx.review.create({
        data: { upload: id, reviewer: res.locals.id, reason },
      });
    });
    res.json({ id });
  });
  app.post("/uploads", auth, allow("hub"), async (req, res) => {
    const fields = z
      .object({ digest: hash, parts: z.number().int().min(1).max(16) })
      .parse(req.body);
    res.json(
      await db.upload.create({ data: { ...fields, hub: res.locals.id } }),
    );
  });
  app.get("/uploads/:id", auth, allow("hub"), async (req, res) => {
    res.json(
      await db.upload.findUniqueOrThrow({
        where: { id: z.uuid().parse(req.params.id), hub: res.locals.id },
        include: { chunks: true },
      }),
    );
  });
  app.post("/uploads/:id", auth, allow("hub"), async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const part = z
      .object({
        index: z.number().int().nonnegative(),
        data: z.base64().max(350000),
        digest: hash,
      })
      .parse(req.body);
    const bytes = Buffer.from(part.data, "base64");
    if (!bytes.length || digest(bytes) !== part.digest)
      fail(400, "Chunk checksum mismatch");
    const session = await db.upload.findUniqueOrThrow({
      where: { id, hub: res.locals.id },
    });
    if (part.index >= session.parts) fail(400, "Invalid chunk number");
    await put("chunks/" + part.digest, bytes);
    res.json(
      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Upload" WHERE id=${id} FOR UPDATE`;
        const key = { upload: id, index: part.index };
        const chunk = await tx.chunk.upsert({
          where: { upload_index: key },
          create: { ...key, digest: part.digest },
          update: {},
        });
        if (chunk.digest !== part.digest) fail(409, "Conflicting chunk");
        const count = await tx.chunk.count({ where: { upload: id } });
        if (count === session.parts) {
          const changed = await tx.upload.updateMany({
            where: { id, status: "open" },
            data: { status: "queued" },
          });
          if (changed.count)
            await emit(tx, "Uploaded", id, res.locals.trace, {
              digest: session.digest,
            });
        }
        return { count };
      }),
    );
  });
  app.get("/uploads", auth, allow("admin"), async (req, res) =>
    res.json(await db.upload.findMany()),
  );
}
export const ingest: Handler = async (tx, e) => {
  const id = z.uuid().parse(e.aggregate);
  const upload = await tx.upload.findUniqueOrThrow({
    where: { id },
    include: { chunks: { orderBy: { index: "asc" } } },
  });
  const bytes = Buffer.concat(
    await Promise.all(upload.chunks.map((c) => get("chunks/" + c.digest))),
  );
  const actual = digest(bytes);
  await put("original/" + actual, bytes);
  const finish = async (status: string) => {
    await tx.upload.update({ where: { id }, data: { status } });
  };
  if (upload.digest !== actual) return finish("review: checksum");
  let sheet;
  try {
    sheet = decode(bytes);
  } catch {
    return finish("review: unreadable");
  }
  if (!(await tx.roster.findUnique({ where: { id: sheet.candidate } })))
    return finish("review: unknown candidate");
  const saved = await tx.sheet.upsert({
    where: { candidate: sheet.candidate },
    update: {},
    create: { ...sheet, digest: actual },
  });
  await finish(
    saved.digest === actual ? "accepted" : "review: conflicting sheet",
  );
};
