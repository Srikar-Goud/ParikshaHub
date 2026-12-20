-- CreateTable
CREATE TABLE "Revision" (
    "version" INTEGER NOT NULL,
    "final" BOOLEAN NOT NULL,
    "at" TIMESTAMP(3),
    "reason" TEXT,
    "stats" JSONB NOT NULL,

    CONSTRAINT "Revision_pkey" PRIMARY KEY ("version")
);

-- CreateTable
CREATE TABLE "Result" (
    "version" INTEGER NOT NULL,
    "candidate" TEXT NOT NULL,
    "detail" JSONB NOT NULL,

    CONSTRAINT "Result_pkey" PRIMARY KEY ("version","candidate")
);

-- AddForeignKey
ALTER TABLE "Result" ADD CONSTRAINT "Result_version_fkey" FOREIGN KEY ("version") REFERENCES "Revision"("version") ON DELETE RESTRICT ON UPDATE CASCADE;

