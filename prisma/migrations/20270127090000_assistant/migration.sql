-- The assistant beside the pages (ADR 0142, #1328): its month's limit, each account's talks with it, their questions and
-- answers, and what a day's questions cost. New tables only: nothing is dropped. Private: ai_reader is given none of them
-- (AI_PRIVATE_TABLES, lib/domain/ai.ts).
-- CreateTable
CREATE TABLE "AssistantSetup" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "monthMost" DECIMAL(6,2) NOT NULL DEFAULT 50,
    "trouble" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AssistantSetup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssistantTalk" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "named" BOOLEAN NOT NULL DEFAULT false,
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "said" TEXT NOT NULL DEFAULT '[]',
    "ledger" JSONB NOT NULL DEFAULT '{}',
    "madeFor" TEXT NOT NULL DEFAULT '',
    "stamp" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssistantTalk_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssistantAsk" (
    "id" SERIAL NOT NULL,
    "talkId" INTEGER NOT NULL,
    "question" TEXT NOT NULL,
    "detailed" BOOLEAN NOT NULL DEFAULT false,
    "place" TEXT NOT NULL DEFAULT '',
    "state" TEXT NOT NULL DEFAULT 'working',
    "doing" TEXT NOT NULL DEFAULT '',
    "why" TEXT NOT NULL DEFAULT '',
    "answer" JSONB,
    "cost" DECIMAL(10,6) NOT NULL DEFAULT 0,
    "steps" INTEGER NOT NULL DEFAULT 0,
    "model" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "seenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "doneAt" TIMESTAMP(3),

    CONSTRAINT "AssistantAsk_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssistantSpend" (
    "day" DATE NOT NULL,
    "cost" DECIMAL(10,6) NOT NULL DEFAULT 0,
    "asks" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssistantSpend_pkey" PRIMARY KEY ("day")
);

-- CreateIndex
CREATE INDEX "AssistantTalk_userId_lastAt_idx" ON "AssistantTalk"("userId", "lastAt");

-- CreateIndex
CREATE INDEX "AssistantAsk_talkId_id_idx" ON "AssistantAsk"("talkId", "id");

-- AddForeignKey
ALTER TABLE "AssistantTalk" ADD CONSTRAINT "AssistantTalk_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssistantAsk" ADD CONSTRAINT "AssistantAsk_talkId_fkey" FOREIGN KEY ("talkId") REFERENCES "AssistantTalk"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AssistantSetup" ADD CONSTRAINT "AssistantSetup_check" CHECK ("id" = 1 AND "monthMost" >= 0);

INSERT INTO "AssistantSetup" ("id", "updatedAt") VALUES (1, CURRENT_TIMESTAMP);

-- A change of the limit is in Change history. What the provider last refused for is no change of a person's.
SELECT audit_table('AssistantSetup', 'id', '', 'trouble,updatedAt');

-- Private: nothing of a talk is read through the read-only login.
REVOKE ALL ON TABLE "AssistantSetup", "AssistantTalk", "AssistantAsk", "AssistantSpend" FROM ai_reader;
