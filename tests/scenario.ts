import { request } from "node:http";
import { scan } from "../simulators/scanning/sheet.js";
import { digest } from "../packages/core/sheet.js";
import { cache } from "../packages/core/runtime.js";
import { get } from "../packages/core/storage.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { PrismaClient } from "@prisma/client";
import { endpoint, sign, token, internal } from "../packages/core/runtime.js";
const seed = Number(process.env.SEED ?? 42);
assert.ok(
  Number.isSafeInteger(seed) && seed >= 0,
  "SEED must be a nonnegative integer",
);
const run = randomUUID();
const admin = token("admin", "admin");
function audit(owner: string) {
  const url = new URL(process.env.DATABASE_URL!);
  url.pathname = "/" + owner;
  url.username = owner;
  return new PrismaClient({ datasourceUrl: url.href });
}
async function call(
  service: string,
  path: string,
  body?: unknown,
  bearer = admin,
  expected = 200,
  trace: string = randomUUID(),
) {
  const response = await fetch(endpoint(service) + path, {
    headers: {
      authorization: "Bearer " + bearer,
      "content-type": "application/json",
      "x-correlation-id": trace,
    },
    method: body ? "POST" : "GET",
    body: JSON.stringify(body),
  });
  const data = await response.json();
  assert.equal(response.status, expected, path + JSON.stringify(data));
  return data;
}
async function until(test: () => Promise<boolean>) {
  for (let i = 0; i < 200; i++) {
    if (await test()) return;
    await sleep(150);
  }
  assert.fail("Timed out: " + test.toString());
}
async function register(i: number) {
  return call(
    "applications",
    "/register",
    {
      email: run + i + "@demo.test",
      password: sign(run),
      name: "Fixture " + i,
      dob: "1998-01-01",
    },
    "",
    201,
  );
}
const form = {
  districts: ["North", "South", "East"],
  ground: false,
  scribe: false,
};
async function one() {
  const { id, token: bearer } = await register(seed);
  const trace = randomUUID();
  const simulate = (mode: string, seconds = 0) =>
    call("gateway", "/simulate", { id, trace, mode, seconds });
  await simulate("timeout");
  await call("applications", "/apply", form, bearer, 200, trace);
  const provider = audit("gateway"),
    local = audit("applications");
  await until(
    async () => !!(await provider.charge.findUnique({ where: { id } })),
  );
  await until(
    async () =>
      !!(await local.inbox.count({
        where: {
          id: (
            await local.outbox.findFirstOrThrow({
              where: { aggregate: id, type: "ChargeRequested" },
            })
          ).id,
        },
      })),
  );
  await Promise.all([simulate("paid"), simulate("failed")]);
  await simulate("paid", 3600);
  await simulate("delay");
  await Promise.all(
    Array.from({ length: 4 }, () =>
      internal("gateway", "/charge", { id, trace }),
    ),
  );
  assert.deepEqual(
    (await provider.charge.findMany({ where: { id } })).map((c) => c.amount),
    [500],
  );
  assert.equal(
    (await call("applications", "/application/" + id, undefined, bearer))
      .status,
    "paid",
  );
  assert.equal(
    await local.outbox.count({ where: { aggregate: id, type: "Eligible" } }),
    1,
  );
  const callbacks = await local.callback.findMany({
    where: { operation: id, status: "paid" },
    orderBy: { observed: "asc" },
  });
  assert.equal(callbacks.length, 2);
  assert.equal(+callbacks[1].observed - +callbacks[0].observed, 3600000);
  await call(
    "applications",
    "/application/" + id,
    undefined,
    token(randomUUID(), "candidate"),
    403,
  );
  await call("applications", "/applications", undefined, bearer, 403);
  console.log(
    "1 PASS: one ₹500 operation, one eligibility, two successes 3600 virtual seconds apart, conflicting failure ignored, ownership enforced",
    trace,
  );
}
const exams = audit("examinations");
async function assertRecovered(owner: PrismaClient, event: string) {
  const deliveries = await owner.delivery.findMany({
    where: { event },
    orderBy: { at: "asc" },
  });
  const committed = deliveries.find((d) => d.state === "committed");
  assert.ok(committed?.redelivered, "Expected RabbitMQ redelivery");
  assert.ok(
    deliveries.some((d) => d.state === "started" && d.boot !== committed.boot),
    "Expected another process to finish the interrupted transaction",
  );
}
async function seating(crash: boolean) {
  const group: string[] = [];
  for (let i = 0; i < 9; i++) {
    const a = await register(seed + i + 100 + (crash ? 1000 : 0));
    group.push(a.id as string);
    await call("applications", "/waive/" + a.id, {});
    await call(
      "applications",
      "/apply",
      {
        districts: [run + (i % 3), "South", "East"],
        ground: i < 6,
        scribe: i < 3,
      },
      a.token,
    );
  }
  await until(
    async () =>
      (await exams.entrant.count({ where: { id: { in: group } } })) === 9,
  );
  for (let i = 0; i < 3; i++)
    await call("examinations", "/centres", {
      centre: run + i + (crash ? "k" : "s"),
      district: run + i,
      capacity: 3,
      ground: 2,
      scribe: 1,
      shift: i + 1,
    });
  await call("examinations", "/centres", {
    centre: run + (crash ? "k" : "s"),
    district: "North",
    capacity: 12,
    ground: 0,
    scribe: 0,
    shift: 1,
  });
  if (crash) {
    if (!cache.isOpen) await cache.connect();
    await cache.set("kill:" + group[4], "1");
  }
  async function allocate() {
    const job = await call("examinations", "/allocate", {});
    await until(
      async () =>
        (await exams.allocation.findUniqueOrThrow({ where: { id: job.id } }))
          .status !== "queued",
    );
    assert.equal(
      (await exams.allocation.findUniqueOrThrow({ where: { id: job.id } }))
        .status,
      "complete",
    );
    return exams.seat.findMany({
      where: { holder: { in: group } },
      orderBy: { id: "asc" },
    });
  }
  const first = await allocate();
  assert.equal(first.length, 9);
  assert.equal(new Set(first.map((s) => s.holder)).size, 9);
  for (const s of first) {
    const i = group.indexOf(s.holder!);
    assert.equal(s.district, run + (i % 3));
    assert.ok(i >= 6 || s.ground);
    assert.ok(i >= 3 || s.scribe);
  }
  for (const repeat of await Promise.all([allocate(), allocate()]))
    assert.deepEqual(first, repeat);
  if (!crash) {
    console.log(
      "2 PASS: 9 distinct holders, three full shifts, all access constraints, competing reruns identical",
    );
    return;
  }
  await until(
    async () =>
      (await exams.card.count({
        where: { candidate: { in: group }, ready: true },
      })) === 9,
  );
  const event = await cache.get("killed:" + group[4]);
  assert.ok(event);
  await assertRecovered(exams, event);
  assert.equal(await exams.inbox.count({ where: { id: event } }), 1);
  for (const id of group) {
    const cards = await exams.card.findMany({ where: { candidate: id } });
    assert.equal(cards.length, 1);
    assert.equal(
      (await get("cards/" + cards[0].id)).subarray(0, 4).toString(),
      "%PDF",
    );
  }
  console.log(
    "4 PASS: SIGKILL after upload, redelivered event committed, 9 unique PDFs",
    event,
  );
}
const evaluationDb = audit("evaluation");
async function seven() {
  if (!(await exams.card.count())) await seating(false);
  await until(
    async () =>
      (await evaluationDb.roster.count()) ===
      (await exams.seat.count({ where: { holder: { not: null } } })),
  );
  const people = await evaluationDb.roster.findMany({ orderBy: { id: "asc" } });
  for (const [i, p] of people.entries()) {
    const answers =
      (await evaluationDb.sheet.findUnique({ where: { candidate: p.id } }))
        ?.answers ??
      "ABCD" +
        "A".repeat((i + seed) % 100) +
        "B".repeat(146 - ((i + seed) % 100));
    const png = scan(p.id, answers);
    async function upload(hub: string, breakConnection = false) {
      const access = token(hub, "hub");
      const { id } = await call(
        "evaluation",
        "/uploads",
        { digest: digest(png), parts: 2 },
        access,
      );
      const path = "/uploads/" + id;
      const half = Math.floor(png.length / 2);
      function chunk(index: number) {
        const bytes = index ? png.subarray(half) : png.subarray(0, half);
        return { index, data: bytes.toString("base64"), digest: digest(bytes) };
      }
      await call("evaluation", path, chunk(0), access);
      if (breakConnection) {
        const body = JSON.stringify(chunk(1));
        await new Promise<void>((resolve) => {
          const req = request(endpoint("evaluation") + path, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "content-length": body.length,
              authorization: "Bearer " + access,
            },
          });
          req.on("error", () => resolve());
          req.write(body.slice(0, body.length / 2), () => {
            req.destroy();
            resolve();
          });
        });
        const session = await call("evaluation", path, undefined, access);
        assert.deepEqual(
          session.chunks.map((c: { index: number }) => c.index),
          [0],
        );
        await call(
          "evaluation",
          path,
          { ...chunk(1), digest: "0".repeat(64) },
          access,
          400,
        );
      }
      await call("evaluation", path, chunk(1), access);
      return id;
    }
    const ids = await Promise.all([
      upload("north", i === 0),
      upload("south"),
      upload("south"),
    ]);
    await until(
      async () =>
        (await evaluationDb.upload.count({
          where: { id: { in: ids }, status: "accepted" },
        })) === 3,
    );
    assert.equal(
      (
        await evaluationDb.sheet.findUniqueOrThrow({
          where: { candidate: p.id },
        })
      ).digest,
      digest(png),
    );
    assert.deepEqual(await get("original/" + digest(png)), png);
  }
  assert.equal(await evaluationDb.sheet.count(), people.length);
  console.log(
    "7 PASS: broken socket resumed, bad checksum rejected, 3 uploads per sheet across 2 hubs, unique sheets",
    people.length,
  );
}
async function ten(crash = false) {
  if (
    !(await evaluationDb.sheet.count()) ||
    (await evaluationDb.sheet.count()) !== (await exams.entrant.count())
  )
    await seven();
  const sheets = await evaluationDb.sheet.findMany();
  const roster = await evaluationDb.roster.findMany();
  for (const final of [false, true]) {
    const keys = [1, 2, 3].map((_, i) => [
      ...(final ? ["B", "BC", "C", "X"] : ["A", "A", "A", "A"]),
      ...Array(145).fill("A"),
      ["A", "C", "D"][i],
    ]);
    const trace = randomUUID();
    if (crash && final) {
      if (!cache.isOpen) await cache.connect();
      await cache.set("crash-score:" + trace, "1", { EX: 60 });
    }
    const { version } = await call(
      "evaluation",
      "/keys",
      {
        keys,
        expected: sheets.length,
        final,
      },
      admin,
      200,
      trace,
    );
    await until(
      async () =>
        (await evaluationDb.scoring.findUniqueOrThrow({ where: { version } }))
          .status === "complete",
    );
    if (crash && final) {
      const event = await cache.get("score-killed:" + trace);
      assert.ok(event);
      assert.ok(await evaluationDb.inbox.findUnique({ where: { id: event } }));
      await assertRecovered(evaluationDb, event);
      console.log("11 PASS: recovered scoring job", event);
    }
    const rows = await evaluationDb.mark.findMany({ where: { version } });
    assert.equal(rows.length, sheets.length);
    const raw = sheets.map((s) => {
      const shift = roster.find((p) => p.id === s.candidate)!.shift;
      return {
        shift,
        id: s.candidate,
        score: [...s.answers].reduce(
          (n, c, i) =>
            n +
            (keys[shift - 1][i] === "X" || keys[shift - 1][i].includes(c)
              ? 1
              : c === "-"
                ? 0
                : -0.25),
          0,
        ),
      };
    });
    const moments = (a: typeof raw) => {
      const mean = a.reduce((n, x) => n + x.score, 0) / a.length;
      return {
        mean,
        sd: Math.sqrt(
          Math.max(
            0,
            a.reduce((n, x) => n + x.score ** 2, 0) / a.length - mean ** 2,
          ),
        ),
      };
    };
    const all = moments(raw);
    for (const m of rows) {
      const x = raw.find((r) => r.id === m.candidate)!;
      assert.equal(m.raw, x.score);
      const group = moments(raw.filter((r) => r.shift === x.shift));
      const expected = group.sd
        ? all.mean + ((x.score - group.mean) * all.sd) / group.sd
        : all.mean;
      assert.equal(m.marks, Math.round(expected * 100) / 100);
      assert.equal(
        m.digest,
        sheets.find((s) => s.candidate === m.candidate)!.digest,
      );
      assert.equal(m.breakdown.slice(0, 4), final ? "WCCD" : "CWWW");
    }
    console.log(
      "10 verified",
      version,
      final ? "revised" : "provisional",
      rows.length,
      "raw and normalized scores",
    );
  }
}
async function five() {
  if (!(await exams.card.count())) await seating(false);
  await until(
    async () => !!(await exams.card.count({ where: { ready: true } })),
  );
  const old = await exams.card.findFirstOrThrow({
    where: { ready: true },
    orderBy: { revision: "desc" },
  });
  const before = await exams.card.count();
  const valid = async (id: string) =>
    (await call("examinations", "/verify/" + id + "." + sign("qr:" + id)))
      .valid;
  assert.equal(await valid(old.id), true);
  const photo = scan(old.candidate, "A".repeat(150)).toString("base64");
  const next = await call(
    "examinations",
    "/photo",
    { photo },
    token(old.candidate, "candidate"),
  );
  assert.equal(next.revision, old.revision + 1);
  assert.equal(await valid(old.id), false);
  await until(() => valid(next.id));
  assert.equal(await exams.card.count(), before + 1);
  assert.equal(
    await exams.outbox.count({
      where: { type: "PhotoReplaced", aggregate: next.id },
    }),
    1,
  );
  console.log("5 PASS: one urgent replacement, old QR invalid, new QR valid");
}
async function nine() {
  if (!(await evaluationDb.scoring.count())) await ten();
  const provisional = await evaluationDb.scoring.findFirstOrThrow({
    where: { final: false, status: "complete" },
    orderBy: { version: "desc" },
  });
  const version = provisional.version;
  const { candidate } = await evaluationDb.mark.findFirstOrThrow({
    where: { version },
  });
  const bearer = token(candidate, "candidate");
  const question =
    1 + (await evaluationDb.objection.count({ where: { candidate, version } }));
  const fields = {
    version,
    question,
    reason: "Two choices accepted in reference",
  };
  const { id } = await call("evaluation", "/objections", fields, bearer);
  await call("evaluation", "/objections", fields, bearer, 409);
  const state = async () =>
    (await evaluationDb.objection.findUniqueOrThrow({ where: { id } })).state;
  await until(async () => (await state()) === "paid");
  await Promise.all(
    Array.from({ length: 8 }, () =>
      call("evaluation", "/objections/" + id, { upheld: true }),
    ),
  );
  await until(async () => (await state()) === "refunded");
  await Promise.all(
    Array.from({ length: 5 }, () =>
      internal("gateway", "/objection", { id, refund: true }),
    ),
  );
  const provider = audit("gateway");
  const rows = await provider.charge.findMany({
    where: { id: { in: ["fee:" + id, "refund:" + id] } },
    orderBy: { amount: "asc" },
  });
  assert.deepEqual(
    rows.map((r) => r.amount),
    [-100, 100],
  );
  assert.equal(
    await evaluationDb.refund.count({ where: { objection: id } }),
    1,
  );
  await assert.rejects(
    evaluationDb.refund.delete({ where: { objection: id } }),
    /immutable/,
  );
  console.log(
    "9 PASS: competing decisions and provider retries produced one immutable ₹100 refund",
  );
}
async function sixteen() {
  if (!(await evaluationDb.sheet.count())) await seven();
  const sheet = await evaluationDb.sheet.findFirstOrThrow();
  const valid = await get("original/" + sheet.digest);
  const count = await evaluationDb.sheet.count();
  const access = token("south", "hub");
  async function upload(bytes: Buffer) {
    const { id } = await call(
      "evaluation",
      "/uploads",
      { digest: digest(bytes), parts: 1 },
      access,
    );
    await call(
      "evaluation",
      "/uploads/" + id,
      { index: 0, data: bytes.toString("base64"), digest: digest(bytes) },
      access,
    );
    return id;
  }
  const bad = await upload(valid.subarray(0, 40));
  const good = await upload(valid);
  await until(
    async () =>
      (await evaluationDb.upload.count({
        where: { id: good, status: "accepted" },
      })) === 1,
  );
  await until(
    async () =>
      (await evaluationDb.upload.count({
        where: { id: bad, status: "review: unreadable" },
      })) === 1,
  );
  assert.equal(await evaluationDb.sheet.count(), count);
  await call("evaluation", "/review/" + bad, {
    reason: "Truncated duplicate, complete original retained",
  });
  assert.equal(await evaluationDb.review.count({ where: { upload: bad } }), 1);
  console.log(
    "16 PASS: corrupt PNG isolated, later valid upload completed, review recorded",
  );
}
async function thirteen() {
  const pub = audit("publication"),
    provider = audit("gateway");
  let revision = await pub.revision.findFirst({
    where: { final: true, at: null },
    orderBy: { version: "desc" },
  });
  const latest = await pub.revision.findFirst({
    where: { at: { not: null } },
    orderBy: { version: "desc" },
  });
  if (!revision || revision.version <= (latest?.version ?? 0)) {
    await ten();
    const last = await evaluationDb.scoring.findFirstOrThrow({
      orderBy: { version: "desc" },
    });
    await until(
      async () =>
        !!(await pub.revision.findUnique({ where: { version: last.version } })),
    );
    revision = await pub.revision.findUniqueOrThrow({
      where: { version: last.version },
    });
  }
  const version = revision.version;
  const n = await pub.result.count({ where: { version } });
  await call("gateway", "/failures", { seconds: 3, dropEvery: 3 });
  try {
    await call("publication", "/publish", {
      version,
      at: new Date(Date.now() + 1000).toISOString(),
      reason: "Corrected answer key and normalisation",
    });
    assert.equal(
      await provider.receipt.count({
        where: { id: { startsWith: version + "/" } },
      }),
      0,
    );
    await until(
      async () =>
        (await pub.dispatch.count({
          where: { version, state: "delivered" },
        })) ===
        n + 1,
    );
    const rows = await pub.dispatch.findMany({ where: { version } });
    const losses = rows.filter((d) => d.state === "unknown");
    assert.ok(losses.length > 0);
    for (const d of losses)
      assert.ok(
        rows.some(
          (r) =>
            r.target === d.target &&
            r.channel === "whatsapp" &&
            r.state === "delivered",
        ),
      );
    assert.ok(rows.some((d) => d.channel === "department" && d.attempts > 1));
    const receipts = await provider.receipt.findMany({
      where: { id: { startsWith: version + "/" } },
    });
    assert.equal(receipts.length, rows.length);
    const webhook = receipts.find((r) => r.channel === "department")!;
    await internal("gateway", "/department", webhook.message);
    assert.equal(
      await provider.receipt.count({ where: { id: webhook.id } }),
      1,
    );
    console.log(
      "13 PASS",
      n,
      "reached with",
      losses.length,
      "silent losses reconciled, signed department retry and duplicate verified",
    );
  } finally {
    await call("gateway", "/failures", { seconds: 0, dropEvery: 50 });
  }
}
async function three() {
  const centre = run + "0s";
  if (!(await exams.seat.count({ where: { centre } }))) await seating(false);
  const before = await exams.seat.findMany({
    where: { holder: { not: null } },
    orderBy: { id: "asc" },
  });
  const affected = before
    .filter((s) => s.centre === centre)
    .map((s) => s.holder!);
  assert.equal(affected.length, 3);
  await until(
    async () =>
      (await exams.card.count({
        where: { candidate: { in: affected }, ready: true },
      })) === 3,
  );
  const old = await exams.card.findMany({
    where: { candidate: { in: affected } },
  });
  async function close() {
    const { id } = await call("examinations", "/cancel", { centre });
    const status = async () =>
      (await exams.allocation.findUniqueOrThrow({ where: { id } })).status;
    await until(async () => (await status()) !== "queued");
    return status();
  }
  assert.match(await close(), /Add compatible/);
  assert.deepEqual(
    await exams.seat.findMany({
      where: { holder: { not: null } },
      orderBy: { id: "asc" },
    }),
    before,
  );
  await call("examinations", "/centres", {
    centre: run + "spare",
    district: run + "0",
    capacity: 3,
    ground: 2,
    scribe: 1,
    shift: 1,
  });
  assert.equal(await close(), "complete");
  const untouched = await exams.seat.findMany({
    where: { holder: { not: null }, centre: { not: run + "spare" } },
    orderBy: { id: "asc" },
  });
  assert.deepEqual(
    untouched,
    before.filter((s) => s.centre !== centre),
  );
  const provider = audit("gateway");
  for (const c of old) {
    const seat = await exams.seat.findUniqueOrThrow({
      where: { holder: c.candidate },
    });
    assert.equal(seat.centre, run + "spare");
    assert.equal(seat.shift, 1);
    const code = c.id + "." + sign("qr:" + c.id);
    assert.equal((await call("examinations", "/verify/" + code)).valid, false);
    const replacement = await exams.card.findUniqueOrThrow({
      where: { candidate_revision: { candidate: c.candidate, revision: 2 } },
    });
    await until(
      async () =>
        (await provider.receipt.count({
          where: { id: "move/" + replacement.id, status: "delivered" },
        })) === 1,
    );
    assert.equal(
      (await exams.card.findUniqueOrThrow({ where: { id: replacement.id } }))
        .ready,
      true,
    );
  }
  console.log(
    "3 PASS: capacity failure rolled back, only 3 affected holders moved, replaced and notified",
  );
}
const scenarios: Record<string, () => Promise<void>> = {
  "1": one,
  "2": () => seating(false),
  "4": () => seating(true),
  "7": seven,
  "10": ten,
};
if (process.argv.includes("9")) scenarios["9"] = nine;
if (process.argv.includes("16")) scenarios["16"] = sixteen;
if (process.argv.includes("13")) scenarios["13"] = thirteen;
if (process.argv.includes("3")) scenarios["3"] = three;
if (process.argv.includes("5")) scenarios["5"] = five;
if (process.argv.includes("11")) scenarios["11"] = () => ten(true);
for (const name of process.argv.slice(2).length
  ? process.argv.slice(2)
  : Object.keys(scenarios))
  await scenarios[name]();
process.exit(0);
