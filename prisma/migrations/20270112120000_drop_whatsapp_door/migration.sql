-- approved-destructive: #849
-- The app's WhatsApp door leaves (Beda 15-12, #849, ADR 0112): no message ever came through it (0 rows in both tables,
-- no number on any account); papers are recorded through the API. With it go what nothing reads: the app's events
-- (never written), the claims of the alerts the clock used to send, and the clock's own minute (the clock is gone).
-- Dropping a table removes its audit trigger and its ai_reader grant with it; its past changes stay in Change history.
DROP TABLE IF EXISTS "WaitingPaper";
DROP TABLE IF EXISTS "WhatsAppMessage";
DROP TABLE IF EXISTS "AppEvent";

ALTER TABLE "User" DROP COLUMN IF EXISTS "whatsapp";

ALTER TABLE "AppState" DROP COLUMN IF EXISTS "lastTickAt",
DROP COLUMN IF EXISTS "alertsDayISO",
DROP COLUMN IF EXISTS "nudgeDayISO";
