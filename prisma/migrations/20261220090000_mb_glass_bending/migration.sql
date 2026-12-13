-- A meter box's door glass holders are bent (Beda 13-12, ADR 0074, #574): Glass passes Cutting, Bending, Painting.
-- 1. The MB plan rows carry '-' in the Glass Bending cell (plan column 42 = PLAN.MB.doneFrom + Glass's 6th part x 5
--    stages + Bending), written there by the old rule ("glass is cut and painted only", 07-12). Cleared, so every MB
--    order gets its Glass Bending stage; each row's before / after goes into the Change history.
-- 2. The count of 09-12 (ADR 0055, migration 20261217090000) gets its Glass Bending rows: his 16637 "bending" 480 pieces
--    = 240 boxes; the other MOs his file counted had no glass bent (0), so the sheet's stale openings (1330 / 905) do not
--    come back. Plan units: boxes (2 glass holders a box), the pieces in the note.
WITH old AS (
  SELECT "id", "cells" FROM "TrackRow"
  WHERE "tab" = 'plan:MB' AND jsonb_typeof("cells") = 'array' AND "cells"->>42 = '-'
), upd AS (
  UPDATE "TrackRow" t SET "cells" = jsonb_set(t."cells", '{42}', '""'::jsonb), "changedAt" = now()
  FROM old WHERE t."id" = old."id"
  RETURNING t."id", old."cells" AS "before", t."cells" AS "after"
)
INSERT INTO "AuditLog" ("table", "rowId", "action", "actorName", "subject", "changed", "before", "after", "reason", "line")
SELECT 'TrackRow', "id"::text, 'update', 'Beda', "after"->>5, ARRAY['cells'], jsonb_build_object('cells', "before"),
       jsonb_build_object('cells', "after"), 'Glass holders are bent: the Glass Bending cell is no longer marked not applicable (ADR 0074)', 'MB'
FROM upd;

WITH base AS (
  SELECT COALESCE(MAX("rowNo"), 999999) AS n FROM "TrackRow" WHERE "tab" = 'count'
), v ("k", "mo", "qty", "note") AS (VALUES
  (1, 'SF01/MO/16637', 240, '480 pcs counted'),
  (2, 'SF01/MO/16639', 0, '0 pcs counted'),
  (3, 'SF01/MO/16640', 0, '0 pcs counted'),
  (4, 'SF01/MO/16643', 0, '0 pcs counted'),
  (5, 'SF01/MO/16645', 0, '0 pcs counted'),
  (6, 'SF01/MO/21020 + SF01/MO/21022', 0, '0 pcs counted')
), ins AS (
  INSERT INTO "TrackRow" ("tab", "rowNo", "cells", "origin", "recordedBy", "recordedAt", "fromFile")
  SELECT 'count', base.n + v."k", jsonb_build_array(46365, 'MB', v."mo", 'Bending', 'Glass', v."qty", v."note"),
         'app', 'Beda', TIMESTAMP '2026-12-12 12:30:00', 'New Microsoft Excel Worksheet.xlsx'
  FROM base, v
  RETURNING "id", "cells"
)
INSERT INTO "AuditLog" ("table", "rowId", "action", "actorName", "subject", "after", "reason", "line")
SELECT 'TrackRow', "id"::text, 'insert', 'Beda', "cells"->>2, jsonb_build_object('cells', "cells"),
       'Count of 09-12 on the floor, Glass Bending (Beda''s file of 12-12; glass bent since 13-12, ADR 0074)', "cells"->>1
FROM ins;
