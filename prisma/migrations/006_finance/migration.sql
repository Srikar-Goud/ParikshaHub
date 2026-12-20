CREATE TABLE "Objection" (
 "id" TEXT PRIMARY KEY, "candidate" TEXT NOT NULL, "version" INTEGER NOT NULL,
 "question" INTEGER NOT NULL CHECK ("question" BETWEEN 1 AND 150),
 "reason" TEXT NOT NULL, "state" TEXT NOT NULL DEFAULT 'payment_pending'
);
CREATE UNIQUE INDEX "Objection_candidate_version_question_key" ON "Objection"("candidate","version","question");
CREATE TABLE "Refund" (
 "objection" TEXT PRIMARY KEY, "operation" TEXT NOT NULL UNIQUE,
 "amount" INTEGER NOT NULL CHECK ("amount"=100), "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE FUNCTION forbid_refund_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Refund records are immutable'; END;
$$;
CREATE TRIGGER immutable_refund BEFORE UPDATE OR DELETE ON "Refund" FOR EACH ROW EXECUTE FUNCTION forbid_refund_change();
CREATE TABLE "Review" (
 "upload" TEXT PRIMARY KEY, "reviewer" TEXT NOT NULL, "reason" TEXT NOT NULL,
 "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
