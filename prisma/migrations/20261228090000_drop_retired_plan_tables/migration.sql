-- approved-destructive: #628
-- Phase 4 of the one-source-of-truth programme (#628): what phases 1-2 retired goes. Take the manual database backup
-- before the deploy (CHANGELOG deploy notes). Counted 14-12 through the API: Plan 1 row, PlanOrder 220, PlanSchedule 102
-- (W50, the same plan the engine's weekly TrackRows hold since migration 20261225090000), 'lists' TrackRows 170 (a copy
-- of the settings tables since migration 20261224090000). Their past changes stay in Change history.
-- 1. The weekly plan's old tables (ADR 0084): unread since #630.
DROP TABLE "PlanSchedule";
DROP TABLE "PlanOrder";
DROP TABLE "Plan";
-- 2. Capacity's own target a day (ADR 0088): unread since phase 2; the line target is LineTarget.
ALTER TABLE "CapItem" DROP COLUMN "targetPerDay";
-- 3. The sheet's Lists rows (ADR 0083): unread since #629; the settings are their own tables.
DELETE FROM "TrackRow" WHERE "tab" = 'lists';
