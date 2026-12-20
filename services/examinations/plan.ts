import type { Seat, Entrant } from "@prisma/client";
export function plan(people: Entrant[], seats: Seat[]) {
  const waiting = people
    .slice()
    .sort((a, b) => +a.at - +b.at || a.id.localeCompare(b.id));
  const assigned = new Map<string, Seat>();
  const cost = (s: Seat) => Number(s.ground) + Number(s.scribe);
  const free = seats
    .filter((s) => !s.holder)
    .sort((a, b) => cost(a) - cost(b) || a.id.localeCompare(b.id));
  for (let round = 0; round < 3; round++)
    for (const p of waiting) {
      if (assigned.has(p.id)) continue;
      const idx = free.findIndex(
        (s) =>
          s.district === p.districts[round] &&
          (!p.ground || s.ground) &&
          (!p.scribe || s.scribe),
      );
      if (idx !== -1) assigned.set(p.id, free.splice(idx, 1)[0]);
    }
  return { assigned, missing: waiting.filter((p) => !assigned.has(p.id)) };
}
