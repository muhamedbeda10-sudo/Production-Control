-- approved-destructive: #774
-- Planning library clean-up (Beda 14-12, card "الاتنين"): "Sheet cut times" timed no plan since ADR 0057 (the laser
-- cut parameters do) and its last reader, the planner Capacity tab's estimate for a plan with no hours file, is gone;
-- dropping it removes its audit trigger and its ai_reader grant with it. Models (BOM) keeps the three columns the
-- build reads (model_id, kva, status); the other 21 were a snapshot of the old component master nothing reads.
DROP TABLE IF EXISTS "LibSheetCutTime";

ALTER TABLE "LibModel"
  DROP COLUMN IF EXISTS "decQty",
  DROP COLUMN IF EXISTS "inW48",
  DROP COLUMN IF EXISTS "assemblies",
  DROP COLUMN IF EXISTS "bodorSheetsPerUnit",
  DROP COLUMN IF EXISTS "sheetsByThk",
  DROP COLUMN IF EXISTS "bodorPartLines",
  DROP COLUMN IF EXISTS "profilePartLines",
  DROP COLUMN IF EXISTS "hasFins",
  DROP COLUMN IF EXISTS "gapCount",
  DROP COLUMN IF EXISTS "family",
  DROP COLUMN IF EXISTS "rev";
