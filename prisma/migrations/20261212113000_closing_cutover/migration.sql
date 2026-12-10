-- Closing's cutover, frozen (#275): what the Plan Tracker showed finished at the cutover, taken once by the app the
-- first time Closing asks; and the plan month a Closing row was added for. Additive only.

-- AlterTable
ALTER TABLE "CloseoutEntry" ADD COLUMN "orderMonth" TEXT;

-- CreateTable
CREATE TABLE "ClosingCutover" (
    "mo" TEXT NOT NULL,
    "item" TEXT NOT NULL,
    "month" TEXT NOT NULL DEFAULT '',
    "qty" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "ClosingCutover_pkey" PRIMARY KEY ("mo","item","month")
);

-- CreateTable
CREATE TABLE "ClosingCutoverRun" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "takenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClosingCutoverRun_pkey" PRIMARY KEY ("id")
);

-- the assistant reads them as it reads the Closing log (closed per person with the closeout tab, lib/domain/ai.ts)
GRANT SELECT ON TABLE public."ClosingCutover" TO ai_reader;
GRANT SELECT ON TABLE public."ClosingCutoverRun" TO ai_reader;
