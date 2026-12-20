import assert from "node:assert/strict";
import { endpoint, token, db } from "../packages/core/runtime.js";
import { setTimeout as wait } from "node:timers/promises";
const revision = await db.revision.findFirstOrThrow({
  where: { final: true },
  orderBy: { version: "desc" },
});
const people = await db.result.findMany({
  where: { version: revision.version },
});
const headers = {
  authorization: "Bearer " + token("admin", "admin"),
  "content-type": "application/json",
};
const at = new Date(Date.now() + 2000);
const r = await fetch(endpoint("publication") + "/publish", {
  method: "POST",
  headers,
  body: JSON.stringify({
    version: revision.version,
    at,
    reason: "Three changed answers and one dropped question",
  }),
});
assert.equal(r.status, 200);
async function lookup(id: string) {
  const r = await fetch(endpoint("publication") + "/result", {
    headers: { authorization: "Bearer " + token(id, "candidate") },
  });
  assert.equal(r.status, 200);
  return r.json();
}
assert.notEqual((await lookup(people[0].candidate))?.version, revision.version);
await wait(+at - Date.now() + 50);
for (const p of people) {
  const { history } = await lookup(p.candidate);
  assert.equal(history[0].version, revision.version);
  assert.equal(history[0].candidate, p.candidate);
  assert.equal(history[0].breakdown.slice(0, 4), "WCCD");
  assert.equal(history[1].breakdown.slice(0, 4), "CWWW");
}
console.log(
  "Gated release verified for",
  people.length,
  "candidates including per-question history",
);
