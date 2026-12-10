-- Feature flags (ADR 0029, #290, Standard 13): a part of the app turned on for the owner, for chosen accounts or for
-- everyone without a deploy (lib/domain/flags.ts registers each key with its issue and, for a rollout, its end day).

-- CreateTable
CREATE TABLE "FeatureFlag" (
    "id" SERIAL NOT NULL,
    "key" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'off',
    "userIds" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "note" TEXT NOT NULL DEFAULT '',
    "updatedBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FeatureFlag_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FeatureFlag_state_check" CHECK ("state" IN ('off', 'owner', 'users', 'all'))
);

-- CreateIndex
CREATE UNIQUE INDEX "FeatureFlag_key_key" ON "FeatureFlag"("key");

-- Who turned which flag on, and for whom (Change history); the actor is named by the app (lib/db.ts AUDITED).
SELECT public.audit_table('FeatureFlag', 'key');

-- Private to the assistant's SQL login (lib/domain/ai.ts AI_PRIVATE_TABLES): no grant, said out loud.
REVOKE ALL ON TABLE "FeatureFlag" FROM ai_reader;

-- AI_IMPORTS=1 on the server becomes the flag "aiImports". Production runs with it on (DEPLOY.md: required, Read papers
-- is the only way production is recorded), so it starts on for everyone; the owner can turn it off in Admin.
INSERT INTO "FeatureFlag" ("key", "state", "note", "updatedBy", "updatedAt")
VALUES ('aiImports', 'all', 'Was AI_IMPORTS=1 on the server', 'migration', CURRENT_TIMESTAMP);

-- Settings.machinePlanning: read by nothing since the machine board, the worklists and the Floor view went (#239,
-- #241). Its one value (false) is in 0_init and the audit log. Destructive: the column cannot come back with its value.
ALTER TABLE "Settings" DROP COLUMN "machinePlanning";
