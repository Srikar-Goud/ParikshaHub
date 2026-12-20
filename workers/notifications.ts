import { emit, type Handler, type Tx } from "../packages/core/events.js";
import { internal } from "../packages/core/runtime.js";
import { z } from "zod";
export async function schedule(
  tx: Tx,
  version: number,
  target: string,
  channel: string,
  at: Date,
  trace: string,
  cause: string,
) {
  const id = [version, target, channel].join("/");
  await tx.dispatch.create({
    data: { id, version, target, channel, state: "scheduled" },
  });
  await emit(
    tx,
    channel === "department" ? "DepartmentDue" : "Notify",
    id,
    trace,
    { channel },
    cause,
    version,
    at,
  );
}
export const moved: Handler = async (tx, e) => {
  const target = z.uuid().parse(e.data.candidate);
  const id = "move/" + e.aggregate;
  await tx.dispatch.create({
    data: {
      id,
      version: e.version,
      target,
      channel: "whatsapp",
      state: "scheduled",
    },
  });
  await emit(
    tx,
    "Notify",
    id,
    e.correlation,
    { channel: "whatsapp" },
    e.id,
    e.version,
  );
};
export const deliver: Handler = async (tx, e) => {
  const d = await tx.dispatch.findUniqueOrThrow({ where: { id: e.aggregate } });
  const { id, version, target, channel } = d;
  if (["delivered", "unknown", "failed"].includes(d.state)) return;
  const move = id.startsWith("move/");
  const release = move
    ? null
    : await tx.revision.findUniqueOrThrow({ where: { version } });
  if (!move && (!release?.at || release.at > new Date()))
    throw Error("Release pending");
  const attempts = d.attempts + 1;
  let state = "retry";
  try {
    const body = {
      id,
      version,
      target,
      subject: move
        ? "New centre assigned. Download your replacement card."
        : "Your result is available.",
    };
    if (channel === "department") {
      const selected = (await tx.result.findMany({ where: { version } }))
        .filter(
          (r) =>
            Number(z.object({ rank: z.number() }).parse(r.detail).rank) <=
            Number(process.env.POSTS ?? 3200),
        )
        .map((r) => r.candidate)
        .sort();
      z.object({ id: z.literal(id), status: z.literal("delivered") }).parse(
        await internal("gateway", "/department", {
          ...body,
          selected,
          reason: release!.reason,
        }),
      );
      state = "delivered";
    } else if (d.state === "checking") {
      state = z
        .object({ status: z.enum(["delivered", "pending", "unknown"]) })
        .parse(await internal("gateway", "/receipt", { id })).status;
      if (state === "pending") state = "checking";
    } else {
      z.object({ id: z.literal(id), status: z.literal("accepted") }).parse(
        await internal("gateway", "/notify", { ...body, channel }),
      );
      state = "checking";
    }
  } catch {
    state = d.state === "checking" ? "checking" : "retry";
  }
  if (state === "unknown" && channel === "sms")
    await schedule(
      tx,
      version,
      target,
      "whatsapp",
      new Date(),
      e.correlation,
      e.id,
    );
  if (["retry", "checking"].includes(state)) {
    if (attempts >= 40) state = "failed";
    else {
      const delay = Math.min(3600000, 300 * 2 ** Math.min(14, attempts - 1));
      await emit(
        tx,
        e.type,
        id,
        e.correlation,
        { channel },
        e.id,
        version,
        new Date(Date.now() + delay),
      );
    }
  }
  await tx.dispatch.update({ where: { id }, data: { state, attempts } });
};
