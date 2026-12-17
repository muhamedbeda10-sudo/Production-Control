-- #1141: a Daily Report cell's units that moved no MO's stage (cut over an MO's plan). Derived only; add-only.
-- The stored days are marked stale so the background pass rebuilds them with it.

-- AlterTable
ALTER TABLE "FactDept" ADD COLUMN     "overDay" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "overNight" DOUBLE PRECISION NOT NULL DEFAULT 0;

UPDATE "FactDay" SET "engineVer" = '';
