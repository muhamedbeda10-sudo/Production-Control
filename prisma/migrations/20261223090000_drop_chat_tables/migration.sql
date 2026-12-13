-- approved-destructive: #593
-- Beda 13-12: no AI in the app (ADR 0077); the chat (#590) and the WhatsApp chat turn (#592) are gone, so their tables
-- go. Beda 13-12 10:04 ("ماتعملش باك اب مفيش وقت"): no manual backup before this deploy; Coolify's nightly backup
-- stands. Their past changes stay in Change history. Kept: AiAction (the API's cards), AiFile (photos sent through
-- the API), AiInboxItem (the inbox).

-- 1. The chat's links on the tables that stay.
ALTER TABLE "AiAction" DROP CONSTRAINT "AiAction_conversationId_fkey";
DROP INDEX "AiAction_conversationId_idx";
ALTER TABLE "AiAction" DROP COLUMN "conversationId", DROP COLUMN "reportedAt";
-- a chat's files go with the chat (attached to a question or not): what is left is the photos sent through the API
-- (POST /api/v1/files, named api-…), the only ones propose_record_papers takes (a paper recorded off a chat photo
-- keeps its own copy under uploads/papers)
DELETE FROM "AiFile" WHERE "conversationId" IS NOT NULL OR "name" NOT LIKE 'api-%';
ALTER TABLE "AiFile" DROP CONSTRAINT "AiFile_conversationId_fkey";
DROP INDEX "AiFile_conversationId_idx";
ALTER TABLE "AiFile" DROP COLUMN "conversationId", DROP COLUMN "tokens";
ALTER TABLE "WhatsAppMessage" DROP COLUMN "conversationId", DROP COLUMN "actionId";

-- 2. The chat's tables.
DROP TABLE "AiFeedback";
DROP TABLE "AiMessage";
DROP TABLE "AiUsage";
DROP TABLE "AiAccess";
DROP TABLE "AiConversation";

-- 3. The assistant's settings become the app's own state: the clock's minute and the morning alerts' day (claims), and
--    ai_reader's password (the API's query tool). The row and its password stay as they are.
DROP TRIGGER "AiSettings_audit_ins" ON "AiSettings";
DROP TRIGGER "AiSettings_audit_upd" ON "AiSettings";
DROP TRIGGER "AiSettings_audit_del" ON "AiSettings";
ALTER TABLE "AiSettings" RENAME TO "AppState";
ALTER TABLE "AppState" RENAME CONSTRAINT "AiSettings_pkey" TO "AppState_pkey";
ALTER TABLE "AppState"
  DROP COLUMN "enabled", DROP COLUMN "apiKeyEnc", DROP COLUMN "apiKeyHint", DROP COLUMN "model", DROP COLUMN "effort",
  DROP COLUMN "chatModel", DROP COLUMN "chatEffort", DROP COLUMN "fileModel", DROP COLUMN "autoModel", DROP COLUMN "autoEffort",
  DROP COLUMN "monthlyUsd", DROP COLUMN "dailyUsd", DROP COLUMN "maxCalls", DROP COLUMN "autoFrom", DROP COLUMN "autoTo",
  DROP COLUMN "autoWeekdays", DROP COLUMN "reviewAt", DROP COLUMN "reviewPaused", DROP COLUMN "loopPaused", DROP COLUMN "planAt",
  DROP COLUMN "checkAt", DROP COLUMN "guardAt", DROP COLUMN "actionsPaused", DROP COLUMN "automationsPaused",
  DROP COLUMN "ideasWeekISO", DROP COLUMN "tickSecretHash", DROP COLUMN "chatKeepDays", DROP COLUMN "updatedBy";
ALTER TABLE "AppState" ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
-- a change in Change history, the password by its name only, the clock's claims not at all
SELECT public.audit_table('AppState', '', 'dbPassword', 'lastTickAt,alertsDayISO');
-- Private to the assistant's SQL login (lib/domain/ai.ts AI_PRIVATE_TABLES): it kept AiSettings' revoke; said out loud.
REVOKE ALL ON TABLE "AppState" FROM ai_reader;
