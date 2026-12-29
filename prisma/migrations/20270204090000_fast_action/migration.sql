-- What a person typed on the daily Fast Action Meeting sheet (#1443): one cell of one of its rows on one day, over what the
-- app fills in by itself (lib/domain/fastAction.ts). A new table, empty: nothing is changed or dropped.
CREATE TABLE "FastActionCell" (
    "id" SERIAL NOT NULL,
    "day" DATE NOT NULL,
    "row" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FastActionCell_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FastActionCell_day_row_field_key" ON "FastActionCell"("day", "row", "field");
ALTER TABLE "FastActionCell" ADD CONSTRAINT "FastActionCell_check" CHECK ("row" <> '' AND "field" <> '' AND length("value") <= 200);

-- Every change in Change history (who, when, old -> new); the actor is named by the app (lib/db.ts AUDITED).
SELECT audit_table('FastActionCell', 'id');

-- The assistant may read it (no person's data in it but who typed).
GRANT SELECT ON TABLE public."FastActionCell" TO ai_reader;
