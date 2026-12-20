CREATE TABLE "Delivery" (
 "id" TEXT PRIMARY KEY, "event" TEXT NOT NULL, "type" TEXT NOT NULL, "correlation" TEXT NOT NULL,
 "cause" TEXT NOT NULL, "producer" TEXT NOT NULL, "consumer" TEXT NOT NULL, "boot" TEXT NOT NULL,
 "redelivered" BOOLEAN NOT NULL, "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "state" TEXT NOT NULL, "attempt" INTEGER NOT NULL, "reason" TEXT, "summary" JSONB NOT NULL
);
CREATE INDEX "Delivery_correlation_at_idx" ON "Delivery"("correlation","at");
CREATE INDEX "Delivery_event_idx" ON "Delivery"("event");
