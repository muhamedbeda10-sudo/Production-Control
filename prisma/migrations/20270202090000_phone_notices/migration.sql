-- Notices on a phone (#1429, #1430, ADR 0149). New columns and a new table; nothing is changed or dropped.
-- The app's own pair of keys for the browsers' push services, made by the app the first time a phone asks for notices.
ALTER TABLE "AppState" ADD COLUMN "pushPublic" TEXT NOT NULL DEFAULT '', ADD COLUMN "pushPrivate" TEXT NOT NULL DEFAULT '';
DROP TRIGGER IF EXISTS "AppState_audit_ins" ON "AppState";
DROP TRIGGER IF EXISTS "AppState_audit_upd" ON "AppState";
DROP TRIGGER IF EXISTS "AppState_audit_del" ON "AppState";
-- the private one is a secret: Change history names that it moved, never what it is
SELECT audit_table('AppState', '', 'dbPassword,pushPrivate', 'lastTickAt,alertsDayISO');

-- A phone (one browser on it) that said yes to notices.
CREATE TABLE "PushDevice" (
  "id" SERIAL NOT NULL,
  "userId" INTEGER NOT NULL,
  "endpoint" TEXT NOT NULL,
  "p256dh" TEXT NOT NULL,
  "auth" TEXT NOT NULL,
  "papersDay" TEXT NOT NULL DEFAULT '',
  "morningDay" TEXT NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "seenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PushDevice_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PushDevice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PushDevice_endpoint_key" ON "PushDevice"("endpoint");
CREATE INDEX "PushDevice_userId_idx" ON "PushDevice"("userId");
-- whoever holds these can write to the phone: not for the assistant's SQL login
REVOKE ALL ON TABLE "PushDevice" FROM ai_reader;
-- a phone that came or went is in Change history; its address and keys are not
SELECT audit_table('PushDevice', 'id', 'endpoint,p256dh,auth', 'papersDay,morningDay,seenAt');
