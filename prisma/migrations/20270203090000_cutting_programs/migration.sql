-- The cutting programs of a panel's project (#1432, ADR 0150): the nesting programs that cut one unit, each run once. The
-- engine counts the project's Cutting units from their runs, from the day its rows name (lib/domain/rules/cuttingPrograms.ts).
-- A new table, empty: no figure moves until a list is typed. Nothing is changed or dropped.
CREATE TABLE "CutProgram" (
    "id" SERIAL NOT NULL,
    "fg" TEXT NOT NULL,
    "no" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "also" TEXT NOT NULL DEFAULT '',
    "thickness" DOUBLE PRECISION,
    "minutes" DOUBLE PRECISION,
    "machine" TEXT NOT NULL DEFAULT '',
    "fromDay" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CutProgram_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CutProgram_fg_no_key" ON "CutProgram"("fg", "no");

-- What the screen checks, kept by the database too.
ALTER TABLE "CutProgram" ADD CONSTRAINT "CutProgram_check" CHECK (btrim("fg") <> '' AND btrim("name") <> '' AND "no" >= 1 AND "fromDay" ~ '^(\d{4}-\d{2}-\d{2})?$');

-- Every change in Change history (who, when, old -> new); the actor is named by the app (lib/db.ts AUDITED).
SELECT audit_table('CutProgram', 'id');

-- The assistant may read it (no person's data in it).
GRANT SELECT ON TABLE public."CutProgram" TO ai_reader;

-- A change counts on the next figures, as every other setting the engine reads (ADR 0083).
CREATE TRIGGER "CutProgram_moves_inputs" AFTER INSERT OR UPDATE OR DELETE ON "CutProgram" FOR EACH STATEMENT EXECUTE FUNCTION track_settings_changed();
