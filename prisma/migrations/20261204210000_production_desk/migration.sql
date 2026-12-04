-- The production desk (Daily log -> Record): one line per machine x BOM x part
-- a shift, spread over the BOM's open orders into PartRecord.
CREATE TABLE IF NOT EXISTS "ProductionLogLine" (
    "id" SERIAL NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "shift" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "product" TEXT NOT NULL,
    "machineId" INTEGER,
    "machineName" TEXT,
    "bom" TEXT NOT NULL,
    "part" TEXT,
    "qty" INTEGER NOT NULL,
    "unit" TEXT NOT NULL,
    "mo" TEXT,
    "runH" DOUBLE PRECISION,
    "downH" DOUBLE PRECISION,
    "downReason" TEXT,
    "note" TEXT,
    "ahead" INTEGER NOT NULL DEFAULT 0,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ProductionLogLine_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ProductionLogLine_date_shift_idx" ON "ProductionLogLine"("date", "shift");
CREATE INDEX IF NOT EXISTS "ProductionLogLine_bom_idx" ON "ProductionLogLine"("bom");
ALTER TABLE "ProductionLogLine" ADD CONSTRAINT "ProductionLogLine_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PartRecord" ADD COLUMN IF NOT EXISTS "logLineId" INTEGER;
CREATE INDEX IF NOT EXISTS "PartRecord_logLineId_idx" ON "PartRecord"("logLineId");
ALTER TABLE "PartRecord" ADD CONSTRAINT "PartRecord_logLineId_fkey" FOREIGN KEY ("logLineId") REFERENCES "ProductionLogLine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "MasterOrder" ADD COLUMN IF NOT EXISTS "dueDate" TIMESTAMP(3);

SELECT audit_table('ProductionLogLine', 'bom');
