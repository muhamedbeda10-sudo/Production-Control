-- approved-destructive: #818
-- The cutting planner is a separate application with its own tables and data (Beda 15-12, #818, ADR 0110): nothing in
-- the app sends it anything or takes its plans in. Gone with it: the Machine plan's copy of an accepted plan (CutPlan,
-- CutPlanLine: 0 rows on 15-12), the lasers' cut parameters (LibLaserCutParam, read only by the planner and the laser
-- times) and Plant setup's machine fields only the planner read (plan code, thickness range, cutting speed, handling,
-- the library's kind / products / rate). Dropping a table removes its audit trigger and its ai_reader grant with it; its
-- past changes stay in Change history. The planner keeps its own copy (planner/02_Machines, laser_cut_params.csv).
DROP TABLE IF EXISTS "CutPlanLine";
DROP TABLE IF EXISTS "CutPlan";
DROP TABLE IF EXISTS "LibLaserCutParam";

ALTER TABLE "Machine" DROP COLUMN IF EXISTS "planCode",
DROP COLUMN IF EXISTS "thkMinMm",
DROP COLUMN IF EXISTS "thkMaxMm",
DROP COLUMN IF EXISTS "cutSpeedPct",
DROP COLUMN IF EXISTS "handlingMinPerSheet",
DROP COLUMN IF EXISTS "kind",
DROP COLUMN IF EXISTS "products",
DROP COLUMN IF EXISTS "rate",
DROP COLUMN IF EXISTS "rateUnit",
DROP COLUMN IF EXISTS "rateSource",
DROP COLUMN IF EXISTS "rateConfidence";
