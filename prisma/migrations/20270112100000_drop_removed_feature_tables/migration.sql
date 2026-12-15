-- approved-destructive: #837
-- The tables and columns of features that left the app, read by no code (Beda 15-12, #837; a backup before the deploy):
-- the Material tab (#397), the drawing & nesting marks, the worklists and machine board (D213), the old department
-- hours (#419), the inbox and its Web Push (14-12), and the Settings columns nothing reads any more (the old Lists
-- J2:J5 figures, the machine board switch, the recording windows, the AI ring and head). Live row counts 15-12: 0 in
-- every table ai_reader can read. Dropping a table removes its audit trigger and its ai_reader grant with it; its past
-- changes stay in Change history.
DROP TABLE IF EXISTS "MoMaterialEntryLine";
DROP TABLE IF EXISTS "MoMaterialEntry";
DROP TABLE IF EXISTS "MoMaterialBomLine";
DROP TABLE IF EXISTS "MoMaterialBom";
DROP TABLE IF EXISTS "MoMaterialSpec";
DROP TABLE IF EXISTS "MaterialRevision";
DROP TABLE IF EXISTS "MaterialImport";
DROP TABLE IF EXISTS "BomPrepEvent";
DROP TABLE IF EXISTS "WorklistMachine";
DROP TABLE IF EXISTS "SheetCutLog";
DROP TABLE IF EXISTS "ManualJob";
DROP TABLE IF EXISTS "DeptDayHours";
DROP TABLE IF EXISTS "AiInboxItem";
DROP TABLE IF EXISTS "PushSubscription";
DROP TABLE IF EXISTS "PushKeys";

ALTER TABLE "Settings" DROP COLUMN IF EXISTS "leadCut",
DROP COLUMN IF EXISTS "leadWeld",
DROP COLUMN IF EXISTS "capacityPerItem",
DROP COLUMN IF EXISTS "dailyTarget",
DROP COLUMN IF EXISTS "machinePlanning",
DROP COLUMN IF EXISTS "nightRecordUntil",
DROP COLUMN IF EXISTS "recordWindows",
DROP COLUMN IF EXISTS "aiRing",
DROP COLUMN IF EXISTS "aiRingLook",
DROP COLUMN IF EXISTS "aiHeadTools";
