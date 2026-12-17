-- Targets name a plan line out of the same list as the other factory settings (SETTING_LINES: TX, MB and the LV panels,
-- LSS #1150 and SLP #1156 among them), but "Target_check" still held the four lines of before, so an LSS or SLP target
-- a day was refused by the database (#1166). The rest of the check is kept as it was.
ALTER TABLE "Target" DROP CONSTRAINT "Target_check";
ALTER TABLE "Target" ADD CONSTRAINT "Target_check" CHECK (
  "line" IN ('TX', 'MB', 'USS', 'PSS', 'LSS', 'SLP') AND ("perDay" IS NULL OR "perDay" >= 0)
  AND ("fromDay" = '' OR "fromDay" ~ '^\d{4}-\d{2}-\d{2}$') AND ("toDay" = '' OR "toDay" ~ '^\d{4}-\d{2}-\d{2}$')
  AND ("fromDay" = '' OR "toDay" = '' OR "fromDay" <= "toDay")
);
