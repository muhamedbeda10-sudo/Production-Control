-- H4 recording log: additive only (no column dropped, no row rewritten).
CREATE TABLE "TrackRecording" (
    "id" SERIAL NOT NULL,
    "kind" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "byId" INTEGER,
    "byName" TEXT,
    "files" JSONB NOT NULL DEFAULT '[]',
    CONSTRAINT "TrackRecording_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TrackRecording_at_idx" ON "TrackRecording"("at");

ALTER TABLE "TrackRow" ADD COLUMN "recordingId" INTEGER,
ADD COLUMN "changedAt" TIMESTAMP(3),
ADD COLUMN "voidedAt" TIMESTAMP(3),
ADD COLUMN "voidedBy" TEXT,
ADD COLUMN "voidReason" TEXT;
CREATE INDEX "TrackRow_recordingId_idx" ON "TrackRow"("recordingId");
ALTER TABLE "TrackRow" ADD CONSTRAINT "TrackRow_recordingId_fkey" FOREIGN KEY ("recordingId") REFERENCES "TrackRecording"("id") ON DELETE SET NULL ON UPDATE CASCADE;
