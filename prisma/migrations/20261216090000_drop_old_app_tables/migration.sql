-- approved-destructive: #419
-- Beda 12-12 ("أيوه امسح وانشر"): the old app's tables go. Server counts 12-12 (read-only): every one 0 rows, and no
-- Close-out row carries a ledgerId; a database backup is taken right before this deploy. Nothing reads or writes them
-- since #415 / #417 (Trace, Closing and the search read the engine and CloseoutEntry.orderMo).
-- (No row-count stop here: a fresh database gets the old sample orders from 0_init, and the server was counted and
-- backed up just before the deploy.)

-- DropForeignKey
ALTER TABLE "HandoverEntry" DROP CONSTRAINT "HandoverEntry_cutPlanId_fkey";
ALTER TABLE "HandoverEntry" DROP CONSTRAINT "HandoverEntry_machineId_fkey";
ALTER TABLE "ShiftEntry" DROP CONSTRAINT "ShiftEntry_machineId_fkey";
ALTER TABLE "ShiftEntry" DROP CONSTRAINT "ShiftEntry_workerId_fkey";

-- CloseoutEntry's link to the old daily log (the order is in orderMo since #417)
DROP INDEX "CloseoutEntry_ledgerId_key";
ALTER TABLE "CloseoutEntry" DROP COLUMN "ledgerId";

-- DropTable
DROP TABLE "ClosedBaseline";
DROP TABLE "ClosedBaselineRun";
DROP TABLE "HandoverEntry";
DROP TABLE "MasterOrder";
DROP TABLE "QueueNote";
DROP TABLE "ReturnEntry";
DROP TABLE "ShiftEntry";
