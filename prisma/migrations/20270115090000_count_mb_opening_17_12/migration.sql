-- The MB check sheet of 17-12 (someone else's record Beda checks the app against, #1149): what it has more than the app on a DMB part x stage goes in as opening, on the
-- 09-12 count (ADR 0055), so no day gets it as production and every paper stays. Each on the one MO where that sheet
-- is higher; where the app is higher (papers that sheet lacks) nothing changes. Plan units (hinge covers 3 a box,
-- glass holders 2 a box). Each row goes into the Change history.
WITH adds ("rowNo", "add", "note") AS (VALUES
  (1000007, 377, '+377 from the MB check sheet 17-12'),
  (1000011,  15, '+15 from the MB check sheet 17-12'),
  (1000015, 140, '+140 from the MB check sheet 17-12'),
  (1000019, 208, '+208 from the MB check sheet 17-12'),
  (1000023,   7, '720 pcs counted; +21 pcs from the MB check sheet 17-12'),
  (1000025, 380, '480 pcs counted; +760 pcs from the MB check sheet 17-12'),
  (1000032, 168, '+168 from the MB check sheet 17-12'),
  (1000034, 217, '+217 from the MB check sheet 17-12'),
  (1000043, 465, '+465 from the MB check sheet 17-12'),
  (1000062, 396, '+396 from the MB check sheet 17-12'),
  (1000074, 280, '+280 from the MB check sheet 17-12'),
  (1000075, 630, '+630 from the MB check sheet 17-12')
), old AS (
  SELECT t."id", t."cells", a."add", a."note"
  FROM "TrackRow" t JOIN adds a ON a."rowNo" = t."rowNo"
  WHERE t."tab" = 'count' AND t."cells"->>1 = 'MB' AND t."voidedAt" IS NULL
), upd AS (
  UPDATE "TrackRow" t
  SET "cells" = jsonb_set(jsonb_set(o."cells", '{5}', to_jsonb((o."cells"->>5)::numeric + o."add")), '{6}', to_jsonb(o."note")),
      "changedAt" = now() AT TIME ZONE 'UTC'
  FROM old o WHERE t."id" = o."id"
  RETURNING t."id", t."cells"
)
INSERT INTO "AuditLog" ("table", "rowId", "action", "actorName", "subject", "before", "after", "reason", "line")
SELECT 'TrackRow', u."id"::text, 'update', 'Beda', u."cells"->>2, jsonb_build_object('cells', o."cells"),
       jsonb_build_object('cells', u."cells"), 'Opening from the MB check sheet of 17-12 on the 09-12 count (#1149, ADR 0055)', 'MB'
FROM upd u JOIN old o ON o."id" = u."id";

UPDATE "TrackMeta" SET "importedAt" = GREATEST(now() AT TIME ZONE 'UTC', "importedAt" + interval '1 millisecond') WHERE "id" = 1;
