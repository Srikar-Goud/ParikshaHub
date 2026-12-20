-- CreateTable
CREATE TABLE "Roster" (
    "id" TEXT NOT NULL,
    "shift" INTEGER NOT NULL,
    "dob" TEXT NOT NULL,

    CONSTRAINT "Roster_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Upload" (
    "id" TEXT NOT NULL,
    "hub" TEXT NOT NULL,
    "digest" TEXT NOT NULL,
    "parts" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',

    CONSTRAINT "Upload_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Chunk" (
    "upload" TEXT NOT NULL,
    "index" INTEGER NOT NULL,
    "digest" TEXT NOT NULL,

    CONSTRAINT "Chunk_pkey" PRIMARY KEY ("upload","index")
);

-- CreateTable
CREATE TABLE "Sheet" (
    "candidate" TEXT NOT NULL,
    "digest" TEXT NOT NULL,
    "answers" TEXT NOT NULL,

    CONSTRAINT "Sheet_pkey" PRIMARY KEY ("candidate")
);

-- CreateTable
CREATE TABLE "Scoring" (
    "version" SERIAL NOT NULL,
    "keys" JSONB NOT NULL,
    "final" BOOLEAN NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "expected" INTEGER NOT NULL,
    "stats" JSONB,

    CONSTRAINT "Scoring_pkey" PRIMARY KEY ("version")
);

-- CreateTable
CREATE TABLE "Mark" (
    "version" INTEGER NOT NULL,
    "candidate" TEXT NOT NULL,
    "digest" TEXT NOT NULL,
    "raw" DOUBLE PRECISION NOT NULL,
    "wrong" INTEGER NOT NULL,
    "marks" DOUBLE PRECISION,
    "rank" INTEGER,
    "breakdown" TEXT NOT NULL,

    CONSTRAINT "Mark_pkey" PRIMARY KEY ("version","candidate")
);

-- CreateIndex
CREATE UNIQUE INDEX "Sheet_digest_key" ON "Sheet"("digest");

-- AddForeignKey
ALTER TABLE "Chunk" ADD CONSTRAINT "Chunk_upload_fkey" FOREIGN KEY ("upload") REFERENCES "Upload"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

