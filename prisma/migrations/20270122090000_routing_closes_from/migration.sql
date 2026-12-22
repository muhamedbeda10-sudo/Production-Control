-- The day a welding step closes its component's welding from (#1239, ADR 0128; blank = the route's last welding step, as
-- before). Beda 22-12: the main door's final output is its grinding from 21-12; the days before keep their stud rows.
-- Expand only.
ALTER TABLE "LibRouting" ADD COLUMN "closesFrom" TEXT NOT NULL DEFAULT '';
ALTER TABLE "LibRouting" ADD CONSTRAINT "LibRouting_closesFrom_check" CHECK ("closesFrom" = '' OR "closesFrom" ~ '^\d{4}-\d{2}-\d{2}$');
UPDATE "LibRouting" SET "closesFrom" = '2026-12-21', "note" = 'moves the plan''s Weld column from 21-12 (Beda 22-12)', "updatedAt" = CURRENT_TIMESTAMP
  WHERE "line" = 'MB' AND "component" = 'M. D.' AND "partNo" = 0 AND "stage" = 'Grinding';
UPDATE "LibRouting" SET "note" = 'moved the plan''s Weld column up to 20-12 (Beda 15-12)', "updatedAt" = CURRENT_TIMESTAMP
  WHERE "line" = 'MB' AND "component" = 'M. D.' AND "partNo" = 0 AND "stage" = 'Stud Welding';
UPDATE "PaperFormCode" SET "note" = 'the main door''s final output from 21-12 (ADR 0128)', "updatedAt" = CURRENT_TIMESTAMP
  WHERE "component" = 'M. D.' AND "stage" = 'Grinding';
