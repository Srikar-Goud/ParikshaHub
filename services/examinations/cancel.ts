import { randomUUID } from "node:crypto";
import { z } from "zod";
import { plan } from "./plan.js";
import { emit, type Handler } from "../../packages/core/events.js";
export const cancel: Handler = async (tx, e) => {
  const centre = z.string().parse(e.data.centre);
  const job = e.aggregate;
  const finish = async (status: string) => {
    await tx.allocation.update({ where: { id: job }, data: { status } });
  };
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(324)`;
  const seats = await tx.seat.findMany();
  if (!seats.some((s) => s.centre === centre))
    return finish("Unknown or already closed centre");
  const moves = new Map<string, string>();
  for (const shift of [1, 2, 3]) {
    const affected = seats
      .filter((s) => s.centre === centre && s.shift === shift && s.holder)
      .map((s) => s.holder!);
    const people = await tx.entrant.findMany({
      where: { id: { in: affected } },
    });
    const { assigned, missing } = plan(
      people,
      seats.filter((s) => s.centre !== centre && s.shift === shift),
    );
    if (missing.length)
      return finish(
        "Add compatible capacity in shift " +
          shift +
          " for " +
          missing.map((p) => p.id).join(", "),
      );
    for (const [id, seat] of assigned) moves.set(id, seat.id);
  }
  // Only retire slots once a complete same-paper replacement exists.
  await tx.closedCentre.create({ data: { centre, job } });
  await tx.seat.deleteMany({ where: { centre } });
  for (const [candidate, seat] of moves) {
    await tx.$queryRaw`SELECT id FROM "Entrant" WHERE id=${candidate} FOR UPDATE`;
    const { photo } = await tx.entrant.findUniqueOrThrow({
      where: { id: candidate },
    });
    const old = await tx.card.findFirstOrThrow({
      where: { candidate },
      orderBy: { revision: "desc" },
    });
    const id = randomUUID(),
      revision = old.revision + 1;
    await tx.seat.update({ where: { id: seat }, data: { holder: candidate } });
    await tx.card.create({ data: { id, candidate, revision } });
    await emit(
      tx,
      "CardMoved",
      id,
      e.correlation,
      { candidate, photo, seat },
      e.id,
      revision,
    );
  }
  await finish("complete");
};
