import { test, expect } from "vitest";
import * as fc from "fast-check";
import { plan } from "../services/examinations/plan.js";
test("allocation is replayable, unique, bounded and compatible under random input order", () => {
  fc.assert(
    fc.property(
      fc.array(fc.integer({ min: 0, max: 2 })),
      fc.array(fc.integer({ min: 0, max: 2 })),
      (needs, supply) => {
        const people = needs.map((n, i) => ({
          id: String(i),
          name: "x",
          at: new Date(i % 3),
          districts: ["a", "b", "c"],
          ground: n > 0,
          scribe: n > 1,
          dob: "1990-01-01",
          photo: "",
        }));
        const seats = supply.map((n, i) => ({
          id: String(i),
          centre: "A",
          district: "a",
          shift: 1,
          holder: null,
          ground: n > 0,
          scribe: n > 1,
        }));
        const { assigned } = plan(people, seats);
        expect(assigned).toEqual(
          plan(people.reverse(), seats.reverse()).assigned,
        );
        expect(assigned.size).toBeLessThanOrEqual(seats.length);
        expect(new Set([...assigned.values()].map((s) => s.id)).size).toBe(
          assigned.size,
        );
        for (const [id, s] of assigned)
          expect(supply[+s.id]).toBeGreaterThanOrEqual(needs[+id]);
      },
    ),
    { seed: 42, numRuns: 250 },
  );
});
