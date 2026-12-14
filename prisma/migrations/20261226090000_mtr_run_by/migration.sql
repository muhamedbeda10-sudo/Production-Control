-- ADR 0086 (#632): the MTR rows also come in through the API (Hermes reads the MTR sheet and sends them). A run says
-- which account sent its rows; n8n's and the app's own read leave it empty. Expand only.
ALTER TABLE "MtrSyncRun" ADD COLUMN "by" TEXT;
