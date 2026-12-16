-- #1104: the facts of each shift of a recorded day (FactShift, FactShiftStage, FactDept, FactMachine, FactRecord,
-- FactAttendance; shift '' = Day + Night) and FactDay.shiftVer. Derived only, rebuilt by lib/server/facts.ts. Add-only.

-- AlterTable
ALTER TABLE "FactDay" ADD COLUMN     "shiftVer" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "FactShift" (
    "id" SERIAL NOT NULL,
    "day" DATE NOT NULL,
    "shift" TEXT NOT NULL,
    "machines" DOUBLE PRECISION NOT NULL,
    "entries" DOUBLE PRECISION NOT NULL,
    "issues" DOUBLE PRECISION NOT NULL,
    "weldSteps" DOUBLE PRECISION NOT NULL,
    "supplied" DOUBLE PRECISION NOT NULL,
    "mtrLines" DOUBLE PRECISION NOT NULL,
    "present" DOUBLE PRECISION NOT NULL,
    "presentTR" DOUBLE PRECISION NOT NULL,
    "presentLV" DOUBLE PRECISION NOT NULL,
    "absent" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FactShift_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FactShiftStage" (
    "id" SERIAL NOT NULL,
    "day" DATE NOT NULL,
    "shift" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "pieces" DOUBLE PRECISION NOT NULL,
    "dayPieces" DOUBLE PRECISION NOT NULL,
    "nightPieces" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FactShiftStage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FactDept" (
    "id" SERIAL NOT NULL,
    "day" DATE NOT NULL,
    "shift" TEXT NOT NULL,
    "group" TEXT NOT NULL,
    "dept" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "component" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "units" DOUBLE PRECISION,
    "pieces" DOUBLE PRECISION NOT NULL,
    "shownNum" DOUBLE PRECISION,
    "shownText" TEXT,
    "counted" DOUBLE PRECISION,
    "target" DOUBLE PRECISION,
    "achieved" DOUBLE PRECISION,
    "fig" TEXT NOT NULL,
    "figTitle" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FactDept_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FactMachine" (
    "id" SERIAL NOT NULL,
    "day" DATE NOT NULL,
    "shift" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "machine" TEXT NOT NULL,
    "line" TEXT NOT NULL,
    "fgBom" TEXT NOT NULL,
    "mo" TEXT NOT NULL,
    "part" TEXT NOT NULL,
    "parts" TEXT NOT NULL,
    "dayPcs" DOUBLE PRECISION NOT NULL,
    "nightPcs" DOUBLE PRECISION NOT NULL,
    "key" TEXT NOT NULL,
    "figTitle" TEXT,
    "partNames" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FactMachine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FactRecord" (
    "id" SERIAL NOT NULL,
    "day" DATE NOT NULL,
    "shift" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "fig" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "logRow" INTEGER NOT NULL,
    "recShift" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "machine" TEXT NOT NULL,
    "mo" TEXT NOT NULL,
    "kva" TEXT NOT NULL,
    "fgBom" TEXT NOT NULL,
    "partsNo" TEXT NOT NULL,
    "part" TEXT NOT NULL,
    "parts" TEXT NOT NULL,
    "qty" DOUBLE PRECISION,
    "pieces" DOUBLE PRECISION NOT NULL,
    "counted" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FactRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FactAttendance" (
    "id" SERIAL NOT NULL,
    "day" DATE NOT NULL,
    "shift" TEXT NOT NULL,
    "area" TEXT NOT NULL,
    "dept" TEXT NOT NULL,
    "total" DOUBLE PRECISION NOT NULL,
    "present" DOUBLE PRECISION NOT NULL,
    "absent" DOUBLE PRECISION NOT NULL,
    "vacation" DOUBLE PRECISION NOT NULL,
    "rental" DOUBLE PRECISION NOT NULL,
    "overtime" DOUBLE PRECISION NOT NULL,
    "leadman" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FactAttendance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FactShift_day_shift_idx" ON "FactShift"("day", "shift");

-- CreateIndex
CREATE INDEX "FactShiftStage_day_shift_idx" ON "FactShiftStage"("day", "shift");

-- CreateIndex
CREATE INDEX "FactDept_day_shift_idx" ON "FactDept"("day", "shift");

-- CreateIndex
CREATE INDEX "FactMachine_day_shift_idx" ON "FactMachine"("day", "shift");

-- CreateIndex
CREATE INDEX "FactRecord_day_shift_idx" ON "FactRecord"("day", "shift");

-- CreateIndex
CREATE INDEX "FactAttendance_day_shift_idx" ON "FactAttendance"("day", "shift");


-- the days built before this hold no shift facts: marked stale, so the pass (at the server's start) builds them again
UPDATE "FactDay" SET "engineVer" = '';

-- read with query_database, as the day's facts
GRANT SELECT ON TABLE public."FactShift" TO ai_reader;
GRANT SELECT ON TABLE public."FactShiftStage" TO ai_reader;
GRANT SELECT ON TABLE public."FactDept" TO ai_reader;
GRANT SELECT ON TABLE public."FactMachine" TO ai_reader;
GRANT SELECT ON TABLE public."FactRecord" TO ai_reader;
GRANT SELECT ON TABLE public."FactAttendance" TO ai_reader;
