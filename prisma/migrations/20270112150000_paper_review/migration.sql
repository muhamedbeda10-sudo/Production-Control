-- Reviewing the Log paper by paper (#931, Beda 16-12): a recording's review mark (who looked at all its rows and when)
-- and where each of its rows was written on its photo (as the reader saw it: { "<TrackRow id>": { file, top, bottom } },
-- 0 = the top of the photo, 1 = its foot), so the paper zooms onto the row. Two columns added: nothing is dropped.
ALTER TABLE "TrackRecording" ADD COLUMN "reviewedAt" TIMESTAMP(3);
ALTER TABLE "TrackRecording" ADD COLUMN "reviewedBy" TEXT;
ALTER TABLE "TrackRecording" ADD COLUMN "places" JSONB NOT NULL DEFAULT '{}';
