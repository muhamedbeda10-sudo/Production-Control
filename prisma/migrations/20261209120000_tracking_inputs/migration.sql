-- The planning sheet's input tabs, row by row, for the tracking engine (app cutover, S1).
CREATE TABLE "TrackRow" (
    "id" SERIAL NOT NULL,
    "tab" TEXT NOT NULL,
    "rowNo" INTEGER NOT NULL,
    "cells" JSONB NOT NULL,
    CONSTRAINT "TrackRow_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "TrackRow_tab_rowNo_key" ON "TrackRow"("tab", "rowNo");

CREATE TABLE "TrackMeta" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "rd" INTEGER,
    "shift" TEXT NOT NULL,
    "mtrError" BOOLEAN NOT NULL DEFAULT false,
    "source" TEXT NOT NULL,
    "rows" INTEGER NOT NULL,
    "engineVer" TEXT NOT NULL,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "importedBy" TEXT,
    CONSTRAINT "TrackMeta_pkey" PRIMARY KEY ("id")
);
