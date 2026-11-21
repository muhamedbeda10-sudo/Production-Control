-- The factory calendar is gone from the app: Fridays are the only days off.
-- Its holidays go with it, and so does the "calendar changed" event and the
-- "on event" automations' hold on it: an automation left with no event to
-- wait for is switched off.

DELETE FROM "AppEvent" WHERE "type" = 'calendar.changed';
UPDATE "Automation"
SET "eventTypes" = array_remove("eventTypes", 'calendar.changed')
WHERE 'calendar.changed' = ANY("eventTypes");
UPDATE "Automation" SET "enabled" = false WHERE "trigger" = 'event' AND cardinality("eventTypes") = 0;

DROP TABLE IF EXISTS "Holiday";
