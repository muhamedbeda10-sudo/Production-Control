-- The app's own errors, kept where Claude reads them after a release (#1292, ADR 0136): until now they stood only in the
-- container's log. One row per error and version, counted. A new table only: nothing is changed or dropped, and the
-- version before runs beside it.
CREATE TABLE "ErrorLog" (
    "id" SERIAL NOT NULL,
    "mark" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "place" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "stack" TEXT NOT NULL DEFAULT '',
    "times" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ErrorLog_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ErrorLog_mark_key" ON "ErrorLog"("mark");
CREATE INDEX "ErrorLog_lastAt_idx" ON "ErrorLog"("lastAt");

GRANT SELECT ON TABLE public."ErrorLog" TO ai_reader;
