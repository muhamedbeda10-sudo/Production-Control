-- Rows recorded in the app (the AI read of a paper, checked and confirmed) beside the rows taken from the sheet:
-- a sheet sync replaces only origin = 'sheet'.
ALTER TABLE "TrackRow" ADD COLUMN "origin" TEXT NOT NULL DEFAULT 'sheet';
ALTER TABLE "TrackRow" ADD COLUMN "recordedBy" TEXT;
ALTER TABLE "TrackRow" ADD COLUMN "recordedAt" TIMESTAMP(3);
ALTER TABLE "TrackRow" ADD COLUMN "fromFile" TEXT;
CREATE INDEX "TrackRow_origin_idx" ON "TrackRow"("origin");

-- A paper read by the production report's AI is kept like the other imports (the same file read twice is shown).
ALTER TABLE "ImportFile" DROP CONSTRAINT "ImportFile_kind_check";
ALTER TABLE "ImportFile" ADD CONSTRAINT "ImportFile_kind_check" CHECK ("kind" IN ('daily-sheet', 'photo', 'plan', 'report'));
