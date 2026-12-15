-- approved-destructive: #802
-- The report copies leave the app (ADR 0107, Beda 15-12: a report exports straight from its tab, its checks shown on
-- the tab, every export logged as a Report export). A copy held a file for 60 minutes; the exports made through it stay
-- in Change history (AuditLog, by the table's name). Dropping the table drops its audit trigger.
DROP TABLE IF EXISTS "ReportCopy";
