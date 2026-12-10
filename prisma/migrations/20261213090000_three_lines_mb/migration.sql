-- Three lines (ADR 0026, #252): the meter boxes (MB) are a line of their own beside the transformers (TR) and the LV
-- panels (LV). No row is deleted.

-- 1. The Closing log's meter box rows, stamped LV before the split, become MB: a row born of an order of the MB plan
--    (its orderMo), or a meter box by its product. The audit trigger keeps each row's before and after (AuditLog).
UPDATE "CloseoutEntry" e SET "line" = 'MB'
WHERE e."line" = 'LV'
  AND (
    upper(btrim(coalesce(e."orderMo", ''))) IN (
      SELECT upper(btrim(r."cells"->>5)) FROM "TrackRow" r
      WHERE r."tab" = 'plan:MB' AND r."voidedAt" IS NULL AND r."origin" <> 'sheet-gone' AND coalesce(r."cells"->>5, '') <> ''
    )
    OR e."product" ~* '(meter\s*box|^\s*(DMB|SMB)\M)'
  );

-- 2. The meter boxes' Plan Tracker is a screen of its own (tracker.mb, and its Closed column). An account that does
--    not see the LV Plan Tracker (where the meter boxes were shown until now) does not see it either; the others keep
--    seeing the meter boxes. A new account starts with every screen closed (NEW_ACCOUNT_HIDDEN_TABS).
UPDATE "User"
SET "hiddenTabs" = array_to_string(ARRAY(
  SELECT DISTINCT t FROM unnest(
    string_to_array("hiddenTabs", ',')
    || CASE WHEN 'tracker.lv' = ANY(string_to_array("hiddenTabs", ',')) THEN ARRAY['tracker.mb', 'tracker.mb-closeout-col'] ELSE ARRAY[]::text[] END
    || CASE WHEN 'tracker.lv-closeout-col' = ANY(string_to_array("hiddenTabs", ',')) THEN ARRAY['tracker.mb-closeout-col'] ELSE ARRAY[]::text[] END
  ) AS t WHERE t <> '' ORDER BY t
), ',')
WHERE 'tracker.lv' = ANY(string_to_array("hiddenTabs", ',')) OR 'tracker.lv-closeout-col' = ANY(string_to_array("hiddenTabs", ','));

-- 3. A Capacity scenario saved before the meter boxes were a line asked for "LV" meaning the panels AND the boxes:
--    it keeps loading both (the simulation's lines are TR, LV, MB now).
UPDATE "CapScenario"
SET "input" = jsonb_set("input"::jsonb, '{lines}', ("input"::jsonb -> 'lines') || '["MB"]'::jsonb)
WHERE jsonb_typeof("input"::jsonb -> 'lines') = 'array'
  AND ("input"::jsonb -> 'lines') ? 'LV'
  AND NOT (("input"::jsonb -> 'lines') ? 'MB');
