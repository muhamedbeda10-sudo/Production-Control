-- The assistant on WhatsApp (#535, ADR 0064; Beda 12-12): the factory's WhatsApp number answers a registered person
-- as that person. Expand only: nothing is dropped or rewritten.

-- 1. A person's WhatsApp number (digits with the country code), set by the owner on Users; one account per number.
ALTER TABLE "User" ADD COLUMN "whatsapp" TEXT;
CREATE UNIQUE INDEX "User_whatsapp_key" ON "User"("whatsapp");
ALTER TABLE "User" ADD CONSTRAINT "User_whatsapp_check" CHECK ("whatsapp" IS NULL OR "whatsapp" ~ '^[1-9][0-9]{7,14}$');

-- 2. Where a chat's questions come from: the app's chat or the person's WhatsApp.
ALTER TABLE "AiConversation" ADD COLUMN "channel" TEXT NOT NULL DEFAULT 'app';
ALTER TABLE "AiConversation" ADD CONSTRAINT "AiConversation_channel_check" CHECK ("channel" IN ('app', 'whatsapp'));

-- 3. Each message taken from a registered number: answered once, whatever Meta (or the relay) repeats. `via` = the
--    way it came: Meta's webhook, or the relay of a linked WhatsApp (Hermes on Beda's own number), which is given its
--    `replies` back in the response, so a repeat gets the same ones.
CREATE TABLE "WhatsAppMessage" (
    "id" SERIAL NOT NULL,
    "waId" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "via" TEXT NOT NULL DEFAULT 'meta',
    "status" TEXT NOT NULL DEFAULT 'received',
    "conversationId" INTEGER,
    "actionId" INTEGER,
    "error" TEXT,
    "replies" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsAppMessage_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WhatsAppMessage_waId_key" ON "WhatsAppMessage"("waId");
CREATE INDEX "WhatsAppMessage_userId_createdAt_idx" ON "WhatsAppMessage"("userId", "createdAt");
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_check" CHECK ("kind" IN ('text', 'image', 'button', 'other') AND "via" IN ('meta', 'relay') AND "status" IN ('received', 'answered', 'ignored', 'failed'));

-- Every message in Change history (who reached the assistant from WhatsApp, when); the actor is named by the app.
SELECT public.audit_table('WhatsAppMessage', 'id');

-- Private to the assistant's SQL login (lib/domain/ai.ts AI_PRIVATE_TABLES): no grant, said out loud.
REVOKE ALL ON TABLE "WhatsAppMessage" FROM ai_reader;
