-- WhatsApp papers wait for Hermes (#592, ADR 0079; Beda 13-12: no AI in the app). A photo (or words) a registered
-- number sends is kept as a waiting paper, the sender is told it came, and Hermes records it through the API.
-- Expand only: nothing is dropped or rewritten.
CREATE TABLE "WaitingPaper" (
    "id" SERIAL NOT NULL,
    "messageId" INTEGER NOT NULL,
    "senderId" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "text" TEXT NOT NULL DEFAULT '',
    "photo" BYTEA,
    "photoType" TEXT,
    "sha256" TEXT,
    "size" INTEGER,
    "state" TEXT NOT NULL DEFAULT 'waiting',
    "note" TEXT,
    "recordingIds" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WaitingPaper_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WaitingPaper_messageId_key" ON "WaitingPaper"("messageId");
CREATE INDEX "WaitingPaper_state_createdAt_idx" ON "WaitingPaper"("state", "createdAt");
CREATE INDEX "WaitingPaper_senderId_createdAt_idx" ON "WaitingPaper"("senderId", "createdAt");
ALTER TABLE "WaitingPaper" ADD CONSTRAINT "WaitingPaper_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "WhatsAppMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WaitingPaper" ADD CONSTRAINT "WaitingPaper_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WaitingPaper" ADD CONSTRAINT "WaitingPaper_check" CHECK (
    "kind" IN ('image', 'text')
    AND "state" IN ('waiting', 'question', 'recorded', 'not-a-paper')
    AND ("sha256" IS NULL OR "sha256" ~ '^[0-9a-f]{64}$')
);

-- Every change in Change history (who marked it, what), the photo and the words left out (named only): a paper
-- marked not a paper keeps nothing of them.
SELECT public.audit_table('WaitingPaper', 'id', 'photo,text');

-- Private to the assistant's SQL login (lib/domain/ai.ts AI_PRIVATE_TABLES): no grant, said out loud.
REVOKE ALL ON TABLE "WaitingPaper" FROM ai_reader;
