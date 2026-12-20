import {
  app,
  auth,
  allow,
  db,
  fail,
  cache,
} from "../../packages/core/runtime.js";
import { emit, type Handler } from "../../packages/core/events.js";
import { grade, stats, normalize, keys } from "./math.js";
import { uploads } from "./uploads.js";
import { z } from "zod";
export const seated: Handler = async (tx, e) => {
  const fields = z
    .object({ shift: z.number().int().min(1).max(3), dob: z.iso.date() })
    .parse(e.data);
  await tx.roster.create({
    data: { id: z.uuid().parse(e.aggregate), ...fields },
  });
};
export function evaluation() {
  uploads();
  app.get("/keys", auth, async (req, res) =>
    res.json(
      await db.scoring.findMany({
        orderBy: { version: "desc" },
        select: {
          keys: true,
          version: true,
          status: true,
          final: true,
          expected: true,
        },
      }),
    ),
  );
  app.get("/roster", auth, allow("admin"), async (req, res) =>
    res.json(await db.roster.findMany({ select: { id: true, shift: true } })),
  );
  app.post("/keys", auth, allow("admin"), async (req, res) => {
    const data = z
      .object({
        keys,
        final: z.boolean(),
        expected: z.number().int().positive(),
      })
      .parse(req.body);
    res.json(
      await db.$transaction(
        async (tx) => {
          const people = await tx.roster.findMany();
          if (
            people.length !== data.expected ||
            new Set(people.map((p) => p.shift)).size !== 3 ||
            (await tx.sheet.count()) !== data.expected ||
            (await tx.upload.count({
              where: { status: { notIn: ["accepted", "reviewed"] } },
            }))
          )
            fail(
              409,
              "Resolve missing sheets, shifts and outstanding uploads first",
            );
          const run = await tx.scoring.create({ data });
          for (const p of people)
            await emit(
              tx,
              "Score",
              p.id,
              res.locals.trace,
              { shift: p.shift, dob: p.dob },
              res.locals.trace,
              run.version,
            );
          return run;
        },
        { timeout: 30000 },
      ),
    );
  });
}
export const score: Handler = async (tx, e) => {
  const { shift } = z
    .object({ shift: z.number().int().min(1).max(3) })
    .parse(e.data);
  const version = e.version;
  const run = await tx.scoring.findUniqueOrThrow({ where: { version } });
  const sheet = await tx.sheet.findUniqueOrThrow({
    where: { candidate: e.aggregate },
  });
  await tx.mark.create({
    data: {
      candidate: e.aggregate,
      digest: sheet.digest,
      version,
      ...grade(sheet.answers, keys.parse(run.keys)[shift - 1]),
    },
  });
  // Serialize the completion check so concurrent last jobs cannot both miss the barrier.
  await tx.$queryRaw`SELECT version FROM "Scoring" WHERE version=${version} FOR UPDATE`;
  const count = await tx.mark.count({ where: { version } });
  if (
    count === Math.ceil(run.expected / 2) &&
    (await cache.getDel("crash-score:" + e.correlation))
  ) {
    await cache.set("score-killed:" + e.correlation, e.id, { EX: 120 });
    process.kill(process.pid, "SIGKILL");
  }
  if (count !== run.expected) return;
  const marks = await tx.mark.findMany({
    where: { version },
    orderBy: { candidate: "asc" },
  });

  const people = new Map((await tx.roster.findMany()).map((p) => [p.id, p]));
  const all = stats(marks.map((m) => m.raw));
  const shifts = [1, 2, 3].map((s) =>
    stats(
      marks
        .filter((m) => people.get(m.candidate)!.shift === s)
        .map((m) => m.raw),
    ),
  );
  const ranked = marks
    .map((m) => {
      const { shift, dob } = people.get(m.candidate)!;
      return {
        ...m,
        dob,
        shift,
        marks: normalize(m.raw, shifts[shift - 1], all),
      };
    })
    .sort(
      (a, b) =>
        b.marks - a.marks ||
        a.wrong - b.wrong ||
        a.dob.localeCompare(b.dob) ||
        a.candidate.localeCompare(b.candidate),
    );
  const results = ranked.map(
    ({ candidate, raw, marks, wrong, breakdown, shift, digest }, index) => ({
      candidate,
      raw,
      marks,
      wrong,
      breakdown,
      shift,
      digest,
      rank: index + 1,
    }),
  );
  for (const { candidate, rank, marks } of results)
    await tx.mark.update({
      where: { version_candidate: { version, candidate } },
      data: { rank, marks },
    });
  await tx.scoring.update({
    where: { version },
    data: { stats: { all, shifts }, status: "complete" },
  });
  await emit(
    tx,
    "Scored",
    String(version),
    e.correlation,
    { results, all, shifts, final: run.final, keys: keys.parse(run.keys) },
    e.id,
    version,
  );
};
