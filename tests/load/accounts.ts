import { db, token } from "../../packages/core/runtime.js";
const last = await db.revision.findFirstOrThrow({
  where: { at: { lte: new Date() } },
  orderBy: { version: "desc" },
});
const rows = await db.result.findMany({
  where: { version: last.version },
  take: Number(process.env.CANDIDATES ?? 100),
});
console.log(JSON.stringify(rows.map((r) => token(r.candidate, "candidate"))));
