import {
  app,
  db,
  allow,
  auth,
  fail,
  internal,
} from "../../packages/core/runtime.js";
import { emit, type Handler } from "../../packages/core/events.js";
import { z } from "zod";
export function objections() {
  app.get(
    "/objections",
    auth,
    allow("candidate", "admin"),
    async (req, res) => {
      res.json(
        await db.objection.findMany({
          where:
            res.locals.role === "admin" ? {} : { candidate: res.locals.id },
        }),
      );
    },
  );
  app.post("/objections", auth, allow("candidate"), async (req, res) => {
    const fields = z
      .object({
        version: z.number().int().positive(),
        question: z.number().int().min(1).max(150),
        reason: z.string().trim().min(5).max(1000),
      })
      .parse(req.body);
    const candidate = res.locals.id;
    res.json(
      await db.$transaction(async (tx) => {
        await tx.mark.findUniqueOrThrow({
          where: { version_candidate: { candidate, version: fields.version } },
        });
        await tx.scoring.findUniqueOrThrow({
          where: { version: fields.version, final: false, status: "complete" },
        });
        const record = await tx.objection.create({
          data: { candidate, ...fields },
        });
        await emit(tx, "ObjectionFee", record.id, res.locals.trace, {
          amount: 100,
        });
        return record;
      }),
    );
  });
  app.post("/objections/:id", auth, allow("admin"), async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const { upheld } = z.object({ upheld: z.boolean() }).parse(req.body);
    res.json(
      await db.$transaction(async (tx) => {
        const changed = await tx.objection.updateMany({
          where: { id, state: "paid" },
          data: { state: upheld ? "refund_pending" : "rejected" },
        });
        if (changed.count && upheld)
          await emit(tx, "RefundDue", id, res.locals.trace, { amount: 100 });
        const current = await tx.objection.findUniqueOrThrow({ where: { id } });
        if (
          !changed.count &&
          !(upheld ? ["refund_pending", "refunded"] : ["rejected"]).includes(
            current.state,
          )
        )
          fail(409, "Invalid decision");
        return current;
      }),
    );
  });
}
export const finance: Handler = async (tx, e) => {
  const id = z.uuid().parse(e.aggregate);
  const refund = e.type === "RefundDue";
  const expected = refund ? "refund_pending" : "payment_pending";
  const current = await tx.objection.findUniqueOrThrow({ where: { id } });
  if (current.state !== expected) return;
  const operation = (refund ? "refund:" : "fee:") + id;
  const receipt = await internal("gateway", "/objection", { id, refund });
  z.object({
    id: z.literal(operation),
    amount: z.literal(refund ? -100 : 100),
  }).parse(receipt);
  if (refund)
    await tx.refund.create({ data: { objection: id, operation, amount: 100 } });
  await tx.objection.update({
    where: { id, state: expected },
    data: { state: refund ? "refunded" : "paid" },
  });
};
