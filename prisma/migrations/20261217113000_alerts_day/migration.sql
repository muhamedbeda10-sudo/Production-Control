-- The app's morning alerts (#522, ADR 0061) claim their day here: one run a factory day, whoever ticks the clock. A
-- clock column like lastTickAt: its change alone is not logged, so the AiSettings triggers are made again with it.
ALTER TABLE "AiSettings" ADD COLUMN "alertsDayISO" TEXT;

DROP TRIGGER IF EXISTS "AiSettings_audit_ins" ON "AiSettings";
DROP TRIGGER IF EXISTS "AiSettings_audit_upd" ON "AiSettings";
DROP TRIGGER IF EXISTS "AiSettings_audit_del" ON "AiSettings";
SELECT audit_table('AiSettings', '', 'apiKeyEnc,apiKeyHint,dbPassword,tickSecretHash', 'lastTickAt,ideasWeekISO,alertsDayISO');
