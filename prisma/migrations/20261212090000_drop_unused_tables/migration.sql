-- Repo audit 10-12 (#241, DEBT-8 / DATA-13; Beda chose to drop them): 28 tables no code reads or writes any more.
-- The old assistant's reports, stores, playbook, memory, checks and jobs; the automations and their runs; the
-- dashboard and Floor layouts and the Floor reminders; the production desk's log lines, the old cut-plan records,
-- the manual jobs' parts, the material usage, the nest runs, the run order and the worklists' overrides, hides and
-- pushes. The columns that pointed at them go too (the inbox's and the assistant files' automation, run and job ids). Their grants to ai_reader go with the tables.
-- CANNOT BE UNDONE: take a database backup by hand before the deploy that carries this (DEPLOY.md, #205).

-- a Floor reminder's inbox message stays in the inbox; marked read, so it does not pop up now that its own popup is gone
UPDATE "AiInboxItem" SET "readAt" = now() WHERE "reminderId" IS NOT NULL AND "readAt" IS NULL;

-- DropForeignKey
ALTER TABLE "HandoverEntry" DROP CONSTRAINT "HandoverEntry_deskLineId_fkey";

-- DropForeignKey
ALTER TABLE "ManualJobPart" DROP CONSTRAINT "ManualJobPart_jobId_fkey";

-- DropForeignKey
ALTER TABLE "NestRunPart" DROP CONSTRAINT "NestRunPart_runId_fkey";

-- DropForeignKey
ALTER TABLE "AiAction" DROP CONSTRAINT "AiAction_automationId_fkey";

-- DropForeignKey
ALTER TABLE "AiPlaybookRevision" DROP CONSTRAINT "AiPlaybookRevision_entryId_fkey";

-- DropForeignKey
ALTER TABLE "AiMemory" DROP CONSTRAINT "AiMemory_userId_fkey";

-- DropForeignKey
ALTER TABLE "AiReport" DROP CONSTRAINT "AiReport_userId_fkey";

-- DropForeignKey
ALTER TABLE "AiReportForm" DROP CONSTRAINT "AiReportForm_reportId_fkey";

-- DropForeignKey
ALTER TABLE "AiReportFormVersion" DROP CONSTRAINT "AiReportFormVersion_reportId_fkey";

-- DropForeignKey
ALTER TABLE "AiReportVersion" DROP CONSTRAINT "AiReportVersion_reportId_fkey";

-- DropForeignKey
ALTER TABLE "AiStoreRow" DROP CONSTRAINT "AiStoreRow_storeId_fkey";

-- DropForeignKey
ALTER TABLE "AiJob" DROP CONSTRAINT "AiJob_userId_fkey";

-- DropForeignKey
ALTER TABLE "AiInboxItem" DROP CONSTRAINT "AiInboxItem_automationId_fkey";

-- DropForeignKey
ALTER TABLE "AiInboxItem" DROP CONSTRAINT "AiInboxItem_reminderId_fkey";

-- DropForeignKey
ALTER TABLE "FloorReminder" DROP CONSTRAINT "FloorReminder_createdById_fkey";

-- DropForeignKey
ALTER TABLE "Automation" DROP CONSTRAINT "Automation_ownerId_fkey";

-- DropForeignKey
ALTER TABLE "AutomationRun" DROP CONSTRAINT "AutomationRun_automationId_fkey";

-- DropForeignKey
ALTER TABLE "CutPlanRecord" DROP CONSTRAINT "CutPlanRecord_lineId_fkey";

-- DropForeignKey
ALTER TABLE "CutPlanRecord" DROP CONSTRAINT "CutPlanRecord_machineId_fkey";

-- DropForeignKey
ALTER TABLE "PartRecord" DROP CONSTRAINT "PartRecord_logLineId_fkey";

-- DropForeignKey
ALTER TABLE "ProductionLogLine" DROP CONSTRAINT "ProductionLogLine_machineId_fkey";

-- DropIndex
DROP INDEX "HandoverEntry_deskLineId_idx";

-- DropIndex
DROP INDEX "AiAction_automationId_idx";

-- DropIndex
DROP INDEX "AiInboxItem_reminderId_idx";

-- DropIndex
DROP INDEX "PartRecord_logLineId_idx";

-- AlterTable
ALTER TABLE "HandoverEntry" DROP COLUMN "deskLineId";

-- AlterTable
ALTER TABLE "AiFile" DROP COLUMN "automationId",
DROP COLUMN "jobId";

-- AlterTable
ALTER TABLE "AiAction" DROP COLUMN "automationId";

-- AlterTable
ALTER TABLE "AiInboxItem" DROP COLUMN "automationId",
DROP COLUMN "reminderId",
DROP COLUMN "runId";

-- AlterTable
ALTER TABLE "PartRecord" DROP COLUMN "logLineId";

-- DropTable
DROP TABLE "WorklistDateOverride";

-- DropTable
DROP TABLE "WorklistLineHide";

-- DropTable
DROP TABLE "WorklistPush";

-- DropTable
DROP TABLE "FloorLayout";

-- DropTable
DROP TABLE "RunOrderEntry";

-- DropTable
DROP TABLE "MaterialUsage";

-- DropTable
DROP TABLE "ManualJobPart";

-- DropTable
DROP TABLE "NestRun";

-- DropTable
DROP TABLE "NestRunPart";

-- DropTable
DROP TABLE "AiPlaybookEntry";

-- DropTable
DROP TABLE "AiPlaybookRevision";

-- DropTable
DROP TABLE "AiMemory";

-- DropTable
DROP TABLE "AiReport";

-- DropTable
DROP TABLE "AiReportForm";

-- DropTable
DROP TABLE "AiReportFormVersion";

-- DropTable
DROP TABLE "AiReportVersion";

-- DropTable
DROP TABLE "DashboardLayout";

-- DropTable
DROP TABLE "AiStore";

-- DropTable
DROP TABLE "AiStoreRow";

-- DropTable
DROP TABLE "AiStoreRevision";

-- DropTable
DROP TABLE "AiJob";

-- DropTable
DROP TABLE "AiCheck";

-- DropTable
DROP TABLE "FloorReminder";

-- DropTable
DROP TABLE "Automation";

-- DropTable
DROP TABLE "AutomationIdea";

-- DropTable
DROP TABLE "AutomationRun";

-- DropTable
DROP TABLE "CutPlanRecord";

-- DropTable
DROP TABLE "ProductionLogLine";

