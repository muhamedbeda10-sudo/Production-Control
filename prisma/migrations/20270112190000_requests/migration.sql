-- #998 (Beda 16-12): Requests, what management asks of Beda, one row each, linked to the numbers it talks about. A new
-- table only: nothing is dropped.

-- CreateTable
CREATE TABLE "Request" (
    "id" SERIAL NOT NULL,
    "received" DATE NOT NULL,
    "fromName" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "ask" TEXT NOT NULL DEFAULT '',
    "kind" TEXT NOT NULL DEFAULT 'explain',
    "priority" TEXT NOT NULL DEFAULT 'normal',
    "due" DATE,
    "status" TEXT NOT NULL DEFAULT 'new',
    "lines" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "refs" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "answer" TEXT NOT NULL DEFAULT '',
    "sourceText" TEXT NOT NULL DEFAULT '',
    "files" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdBy" TEXT,
    "updatedBy" TEXT,

    CONSTRAINT "Request_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Request_status_due_idx" ON "Request"("status", "due");

-- What the app checks, kept by the database too.
ALTER TABLE "Request" ADD CONSTRAINT "Request_check" CHECK (
  btrim("fromName") <> '' AND btrim("subject") <> ''
  AND "kind" IN ('explain', 'action', 'info', 'plan', 'supply', 'design', 'other')
  AND "priority" IN ('high', 'normal', 'low')
  AND "status" IN ('new', 'doing', 'answered', 'closed')
  AND jsonb_typeof("files") = 'array'
);

-- Every change in Change history (who, when, old -> new); the actor is named by the app (lib/db.ts AUDITED).
SELECT audit_table('Request', 'id');

-- The assistant and Hermes read them with query_database (management's asks, no person's private data).
GRANT SELECT ON TABLE public."Request" TO ai_reader;
