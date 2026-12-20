import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { db, token, endpoint } from "../../packages/core/runtime.js";
import { scan } from "../../simulators/scanning/sheet.js";

const cohort = await db.card.findMany({
  where: { ready: true },
  distinct: ["candidate"],
  take: 19,
  orderBy: { candidate: "asc" },
});
assert.ok(cohort.length >= 4, "Run the mandatory scenarios first");
const users = Number(process.env.USERS ?? 8);
const rounds = Number(process.env.ROUNDS ?? 12);
const latencies: number[] = [];
let pending = 0,
  downloaded = 0,
  bytes = 0,
  overlap = 0;
const headers = (id: string) => ({
  authorization: "Bearer " + token(id, "candidate"),
  "content-type": "application/json",
});
const service = endpoint("examinations");
const started = performance.now();
// Keep half of the cohort downloadable while the other half is regenerated.
const replacing = cohort.slice(0, Math.floor(cohort.length / 2));
const revisions = await Promise.all(
  replacing.map(async ({ candidate }) => {
    const photo = scan(candidate, "B".repeat(150)).toString("base64");
    const r = await fetch(service + "/photo", {
      method: "POST",
      headers: headers(candidate),
      body: JSON.stringify({ photo }),
    });
    assert.equal(r.status, 200);
    return (await r.json()).id as string;
  }),
);
const readStart = performance.now();
await Promise.all(
  Array.from({ length: users }, async (_, i) => {
    for (let j = 0; j < rounds; j++) {
      const candidate = cohort[(i * 3 + j) % cohort.length].candidate;
      const begin = performance.now();
      const status = await fetch(service + "/card", {
        headers: headers(candidate),
      });
      assert.equal(status.status, 200);
      const card = await status.json();
      assert.equal(card.candidate, candidate);
      const download = await fetch(service + "/card?download=1", {
        headers: headers(candidate),
      });
      if (download.status === 409) {
        assert.equal(card.ready, false);
        pending++;
        await download.text();
        continue;
      }
      assert.equal(download.status, 200);
      const pdf = Buffer.from(await download.arrayBuffer());
      assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
      bytes += pdf.length;
      downloaded++;
      latencies.push(performance.now() - begin);
      if (
        await db.card.count({ where: { id: { in: revisions }, ready: false } })
      )
        overlap++;
    }
  }),
);
const elapsed = performance.now() - readStart;
for (
  let i = 0;
  i < 200 &&
  (await db.card.count({ where: { id: { in: revisions }, ready: false } }));
  i++
)
  await new Promise((r) => setTimeout(r, 100));
assert.equal(
  await db.card.count({ where: { id: { in: revisions }, ready: true } }),
  revisions.length,
);
assert.ok(overlap > 0, "No PDF was downloaded during generation");
assert.equal(pending + downloaded, users * rounds);
latencies.sort((a, b) => a - b);
console.log(
  JSON.stringify(
    {
      users,
      rounds,
      subjects: cohort.length,
      reissued: revisions.length,
      pending,
      downloaded,
      overlap,
      bytes,
      elapsedMs: elapsed,
      fullTestMs: performance.now() - started,
      pdfPerSecond: (downloaded * 1000) / elapsed,
      p95StatusAndDownloadMs: latencies[Math.ceil(latencies.length * 0.95) - 1],
    },
    null,
    2,
  ),
);
