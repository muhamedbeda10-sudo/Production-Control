-- The files sent with a question to the assistant (#1372): [{ id (AiFile), name, type }]. A new column with its default: no
-- row changes and nothing is dropped.
ALTER TABLE "AssistantAsk" ADD COLUMN "files" JSONB NOT NULL DEFAULT '[]';
