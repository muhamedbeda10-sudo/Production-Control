-- API tokens (#585, ADR 0076; Beda 13-12): a program outside the browser (a Claude session) works the app as an
-- account, with its rights, through /api/v1. Expand only: nothing is dropped or rewritten.
CREATE TABLE "ApiToken" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "hint" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "ApiToken_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ApiToken_hash_key" ON "ApiToken"("hash");
CREATE INDEX "ApiToken_userId_idx" ON "ApiToken"("userId");
ALTER TABLE "ApiToken" ADD CONSTRAINT "ApiToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- the sha256 of the token, as hex; never the token itself
ALTER TABLE "ApiToken" ADD CONSTRAINT "ApiToken_hash_check" CHECK ("hash" ~ '^[0-9a-f]{64}$');

-- Made and revoked are logged by the app (AUDITED_BY_HAND): a trigger would log every minute of use.
-- Private to the assistant's SQL login (lib/domain/ai.ts AI_PRIVATE_TABLES): no grant, said out loud.
REVOKE ALL ON TABLE "ApiToken" FROM ai_reader;
