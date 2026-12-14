-- ADR 0084 (#630): the TR weekly plan has one store, the engine's Weekly Plan rows. A row the app imported carries
-- three more cells (lib/tracking/weeklyRows.ts WEEKLY_PLAN_COLS): its order row's description and required quantity
-- and the plan's first oven day (a day serial), so the plan's orders and oven days are read back from the rows alone.
-- The imported weeks' rows in force (W50 today) get them from the plan tables the import wrote until now: the MO's
-- first description and its largest required quantity (as the import merged them), the plan's start. Checked on the
-- live W50 before: its 142 rows read back as the 220 orders and 102 oven days of PlanOrder / PlanSchedule. W50 is the
-- only plan in Plan on 14-12 (the weeks before came from the sheet, whose rows never were a plan of the app's).
-- Plan / PlanOrder / PlanSchedule are no longer written or read; they are dropped after a backup in phase 4 (#628).
WITH mo AS (
  SELECT o."planNo", o.mo,
         (array_agg(o.description ORDER BY o.id) FILTER (WHERE o.description IS NOT NULL AND o.description <> ''))[1] AS description,
         max(o."requiredQty") AS required
  FROM "PlanOrder" o
  GROUP BY o."planNo", o.mo
)
UPDATE "TrackRow" r
SET cells = r.cells || jsonb_build_array(coalesce(mo.description, ''), mo.required, p."startDate"::date - DATE '1899-12-30')
FROM "Plan" p
JOIN mo ON mo."planNo" = p."planNo"
WHERE r.tab = 'weekly' AND r.origin = 'app' AND r."voidedAt" IS NULL
  AND jsonb_typeof(r.cells) = 'array' AND jsonb_array_length(r.cells) = 8
  AND jsonb_typeof(r.cells -> 0) = 'number' AND (r.cells ->> 0)::numeric = p."planNo"
  AND r.cells ->> 1 = mo.mo;

-- the inputs changed: the next read takes them again
UPDATE "TrackMeta" SET "importedAt" = GREATEST(now() AT TIME ZONE 'UTC', "importedAt" + interval '1 millisecond');
