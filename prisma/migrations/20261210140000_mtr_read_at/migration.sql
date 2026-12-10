-- The MTR sync: when the rows of the last run that wrote were read. A run with rows read before it is refused
-- (409 stale): an older read never overwrites a newer one.
-- AlterTable
ALTER TABLE "TrackMeta" ADD COLUMN "mtrReadAt" TIMESTAMP(3);
