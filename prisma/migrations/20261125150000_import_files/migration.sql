-- The files brought in and saved from — the daily production report (Excel)
-- and a production sheet's photo on the Plan Tracker, a plan workbook on the
-- Orders Registry: who, when, as what, known by the SHA-256 of the file's
-- bytes, so the same file picked again is told so before it is saved twice.
-- A new table only: nothing already recorded is touched.

CREATE TABLE "ImportFile" (
    "id" SERIAL NOT NULL,
    "kind" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "fileName" TEXT NOT NULL DEFAULT '',
    "size" INTEGER NOT NULL DEFAULT 0,
    "line" TEXT,
    "about" TEXT,
    "lines" INTEGER NOT NULL DEFAULT 0,
    "again" BOOLEAN NOT NULL DEFAULT false,
    "byId" INTEGER,
    "by" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ImportFile_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ImportFile_kind_check" CHECK ("kind" IN ('daily-sheet', 'photo', 'plan'))
);

CREATE INDEX "ImportFile_kind_sha256_idx" ON "ImportFile"("kind", "sha256");
CREATE INDEX "ImportFile_createdAt_idx" ON "ImportFile"("createdAt");
