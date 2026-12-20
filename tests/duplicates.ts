import * as fc from "fast-check";
import assert from "node:assert/strict";
import { db, token, endpoint } from "../packages/core/runtime.js";
import { digest } from "../packages/core/sheet.js";
import { get } from "../packages/core/storage.js";
import { setTimeout as wait } from "node:timers/promises";
const fixture = await db.sheet.findFirstOrThrow();
const original = await get("original/" + fixture.digest);
await fc.assert(
  fc.asyncProperty(
    fc.array(fc.constantFrom("north", "west", "east"), {
      minLength: 1,
      maxLength: 5,
    }),
    fc.boolean(),
    async (hubs, reverse) => {
      const sessions = await Promise.all(
        hubs.map(async (hub) => {
          const send = async (path: string, data: unknown) => {
            const res = await fetch(
              endpoint("evaluation") + "/uploads" + path,
              {
                method: "POST",
                headers: {
                  authorization: "Bearer " + token(hub, "hub"),
                  "content-type": "application/json",
                },
                body: JSON.stringify(data),
              },
            );
            assert.equal(res.status, 200);
            return res.json();
          };
          const { id } = await send("", { digest: fixture.digest, parts: 2 });
          const middle = Math.floor(original.length / 2);
          for (const index of reverse ? [1, 1, 0] : [0, 0, 1]) {
            const bytes = index
              ? original.subarray(middle)
              : original.subarray(0, middle);
            await send("/" + id, {
              index,
              digest: digest(bytes),
              data: bytes.toString("base64"),
            });
          }
          return id;
        }),
      );
      const where = { id: { in: sessions }, status: "accepted" };
      for (
        let i = 0;
        i < 100 && (await db.upload.count({ where })) !== sessions.length;
        i++
      )
        await wait(100);
      assert.equal(await db.upload.count({ where }), sessions.length);
      assert.deepEqual(
        await db.sheet.findMany({ where: { candidate: fixture.candidate } }),
        [fixture],
      );
    },
  ),
  { seed: Number(process.env.SEED ?? 42), numRuns: 15 },
);
console.log(
  "15 generated concurrent upload sequences preserved the original sheet",
);
