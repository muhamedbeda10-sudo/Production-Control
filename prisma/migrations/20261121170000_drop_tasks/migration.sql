-- Tasks are gone from the app: the tasks, their people, their threads, the
-- kept tasks and the repeating ones go with them, and so does everything that
-- pointed at them — the inbox's task news, the automations and their ideas
-- that gave tasks, and the task events.

-- the inbox's task news, then its link to a task
DELETE FROM "AiInboxItem" WHERE "kind" = 'task' OR "taskId" IS NOT NULL;
ALTER TABLE "AiInboxItem" DROP COLUMN IF EXISTS "taskId";

-- the automations that gave a task (their runs go with them), and the ideas for one
DELETE FROM "Automation" WHERE "action" = 'task';
DELETE FROM "AutomationIdea" WHERE "group" = 'Tasks' OR "config"->>'action' = 'task';
ALTER TABLE "Automation" DROP COLUMN IF EXISTS "taskDueDays";
ALTER TABLE "Automation" DROP COLUMN IF EXISTS "taskUrgent";

-- what happened to tasks, and the "on event" automations' hold on it: an
-- automation left with no event to wait for is switched off
DELETE FROM "AppEvent" WHERE "type" LIKE 'task.%';
UPDATE "Automation"
SET "eventTypes" = array_remove(array_remove(array_remove(array_remove("eventTypes", 'task.given'), 'task.done'), 'task.approved'), 'task.returned')
WHERE "eventTypes" && ARRAY['task.given', 'task.done', 'task.approved', 'task.returned']::text[];
UPDATE "Automation" SET "enabled" = false WHERE "trigger" = 'event' AND cardinality("eventTypes") = 0;

-- the tables, children first
DROP TABLE IF EXISTS "TaskUpdate";
DROP TABLE IF EXISTS "TaskAssignee";
DROP TABLE IF EXISTS "Task";
DROP TABLE IF EXISTS "TaskRepeat";
DROP TABLE IF EXISTS "TaskTemplate";
