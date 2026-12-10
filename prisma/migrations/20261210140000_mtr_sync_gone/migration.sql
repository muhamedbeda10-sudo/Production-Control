-- The MTR sync (Codex's reviews 10-12):
-- TrackMeta.mtrReadAt, the watermark: when the rows of the last run taken were read; a run with rows read at or before
-- it is refused (409 stale), so an older read never overwrites a newer one.
-- MtrSyncRun: the rows made "sheet-gone" (TrackRow.origin: kept, left out of the engine), revived, and the rows read
-- whose quantity is not a number.
-- AlterTable
ALTER TABLE "TrackMeta" ADD COLUMN "mtrReadAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "MtrSyncRun" ADD COLUMN "gone" INTEGER,
ADD COLUMN "revived" INTEGER,
ADD COLUMN "badQty" INTEGER;
