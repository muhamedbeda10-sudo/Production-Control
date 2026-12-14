-- approved-destructive: #628
-- Phase 4 of the one-source-of-truth programme (#628): the hand-kept Production workers list goes with its screen. No
-- figure reads it since phase 2 (Capacity counts the attendance papers only, ADR 0088); the shift hours moved to Plant
-- setup. Counted 14-12 through the API: Worker 25 rows, WorkerMachine 0. Take the manual database backup before the
-- deploy (CHANGELOG deploy notes). Their past changes stay in Change history; triggers, grants and indexes go with them.
DROP TABLE "WorkerMachine";
DROP TABLE "Worker";
