-- Setup › Forms (#1059, Beda 16-12): each form keeps an Excel copy beside its PDF, and a form may be of every line
-- (the daily papers checklist: which papers must be handed in each day, day and night).
ALTER TABLE "PaperForm" ADD COLUMN "excel" JSONB;

ALTER TABLE "PaperForm" DROP CONSTRAINT "PaperForm_check";
ALTER TABLE "PaperForm" ADD CONSTRAINT "PaperForm_check" CHECK ("line" IN ('TR', 'LV', 'MB', 'All') AND btrim("name") <> '');

INSERT INTO "PaperForm" ("name", "line", "deptId", "stage", "machines", "rev", "columns", "note", "sortOrder", "updatedAt") VALUES
  ('Daily papers checklist', 'All', NULL, '', '', 'rev 1 · 16-12-2026', 'one row per paper to hand in: received ✓, handed in by, time, for DAY and NIGHT', 'the clerk''s list of every paper of the day (one per machine where the form is per machine); a shop that did not work writes NO PRODUCTION in its box', 0, CURRENT_TIMESTAMP)
ON CONFLICT ("name") DO NOTHING;
