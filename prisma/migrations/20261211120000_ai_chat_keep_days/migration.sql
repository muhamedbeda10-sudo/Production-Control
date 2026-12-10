-- The owner's "keep chats for N days" (AI assistant settings → General): 0 keeps every chat until its owner
-- deletes it, as before; nothing is deleted until the owner sets a number (lib/server/clock.ts).
ALTER TABLE "AiSettings" ADD COLUMN "chatKeepDays" INTEGER NOT NULL DEFAULT 0;
