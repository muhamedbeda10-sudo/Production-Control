-- approved-destructive: #1011
-- Dated targets (#1011, ADR 0123, Beda 16-12): a target a day for a line, a stage, a component or a machine, valid from
-- a day to a day. The line targets come over undated (always valid), so no figure moves; then LineTarget goes. Take the
-- backup before the deploy (CHANGELOG deploy notes). Its past changes stay in Change history.

-- CreateTable
CREATE TABLE "Target" (
    "id" SERIAL NOT NULL,
    "line" TEXT NOT NULL,
    "stage" TEXT NOT NULL DEFAULT '',
    "component" TEXT NOT NULL DEFAULT '',
    "machine" TEXT NOT NULL DEFAULT '',
    "perDay" DOUBLE PRECISION,
    "fromDay" TEXT NOT NULL DEFAULT '',
    "toDay" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Target_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Target_line_stage_component_machine_fromDay_key" ON "Target"("line", "stage", "component", "machine", "fromDay");

-- What the app checks, kept by the database too.
ALTER TABLE "Target" ADD CONSTRAINT "Target_check" CHECK (
  "line" IN ('TX', 'MB', 'USS', 'PSS') AND ("perDay" IS NULL OR "perDay" >= 0)
  AND ("fromDay" = '' OR "fromDay" ~ '^\d{4}-\d{2}-\d{2}$') AND ("toDay" = '' OR "toDay" ~ '^\d{4}-\d{2}-\d{2}$')
  AND ("fromDay" = '' OR "toDay" = '' OR "fromDay" <= "toDay")
);

-- The line targets as they stand, undated.
INSERT INTO "Target" ("line", "perDay", "sortOrder", "updatedAt")
SELECT "line", "perDay", "sortOrder", CURRENT_TIMESTAMP FROM "LineTarget" ORDER BY "sortOrder", "line";

-- Every change in Change history; the assistant and Hermes read it with query_database.
SELECT audit_table('Target', 'id');
GRANT SELECT ON TABLE public."Target" TO ai_reader;

-- A change moves the inputs' stamp, so the next figures read it (as every settings table, migration 20261224090000).
CREATE TRIGGER "Target_moves_inputs" AFTER INSERT OR UPDATE OR DELETE ON "Target" FOR EACH STATEMENT EXECUTE FUNCTION track_settings_changed();

DROP TABLE "LineTarget";
