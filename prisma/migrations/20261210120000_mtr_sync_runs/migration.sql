-- The hourly MTR sync's run log (POST /api/tracking/mtr-sync): every run, ok, unchanged, refused or failed.
-- CreateTable
CREATE TABLE "MtrSyncRun" (
    "id" SERIAL NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "source" TEXT NOT NULL,
    "result" TEXT NOT NULL,
    "read" INTEGER,
    "stored" INTEGER,
    "added" INTEGER,
    "changed" INTEGER,
    "missing" INTEGER,
    "textDates" INTEGER,
    "textDatesConverted" INTEGER,
    "datesCorrected" INTEGER,
    "datesSkipped" INTEGER,
    "tookMs" INTEGER NOT NULL,
    "message" TEXT,
    "details" JSONB,

    CONSTRAINT "MtrSyncRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MtrSyncRun_at_idx" ON "MtrSyncRun"("at");

