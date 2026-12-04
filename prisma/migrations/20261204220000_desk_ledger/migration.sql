-- The production desk's whole units reach the Daily log ledger (HandoverEntry),
-- which the Plan Tracker, the worklists and the daily report read.
ALTER TABLE "HandoverEntry" ADD COLUMN IF NOT EXISTS "deskLineId" INTEGER;
CREATE INDEX IF NOT EXISTS "HandoverEntry_deskLineId_idx" ON "HandoverEntry"("deskLineId");
ALTER TABLE "HandoverEntry" ADD CONSTRAINT "HandoverEntry_deskLineId_fkey" FOREIGN KEY ("deskLineId") REFERENCES "ProductionLogLine"("id") ON DELETE SET NULL ON UPDATE CASCADE;
