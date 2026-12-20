-- CreateTable
CREATE TABLE "Entrant" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "dob" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "districts" TEXT[],
    "ground" BOOLEAN NOT NULL,
    "scribe" BOOLEAN NOT NULL,
    "photo" TEXT NOT NULL,

    CONSTRAINT "Entrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Seat" (
    "id" TEXT NOT NULL,
    "district" TEXT NOT NULL,
    "centre" TEXT NOT NULL,
    "shift" INTEGER NOT NULL,
    "ground" BOOLEAN NOT NULL,
    "scribe" BOOLEAN NOT NULL,
    "holder" TEXT,

    CONSTRAINT "Seat_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Allocation" (
    "id" TEXT NOT NULL,
    "status" TEXT NOT NULL,

    CONSTRAINT "Allocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Card" (
    "id" TEXT NOT NULL,
    "candidate" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "ready" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "Card_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Seat_holder_key" ON "Seat"("holder");

-- CreateIndex
CREATE UNIQUE INDEX "Card_candidate_revision_key" ON "Card"("candidate", "revision");

