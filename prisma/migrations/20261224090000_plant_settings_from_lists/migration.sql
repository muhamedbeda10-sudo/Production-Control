-- The Lists tab's settings become app tables (ADR 0083, #629). The tab has had no writer since 09-12 (the planning
-- sheet is history), yet the engine read the pieces per unit, the daily targets, the off days, the MTR item map, the
-- paper BoM corrections, the departments with their areas and expected papers, the parts of each line and the machine
-- names papers give from it. Each is now a table of Plant setup or the Planning library, edited there and kept in
-- Change history; the engine reads them through lib/server/plantSettings.ts.
-- Expand only: the 'lists' rows stay in TrackRow (nothing reads them any more) until the cleanup of Phase 4 drops them,
-- so an image rolled back still finds them.

-- CreateTable
CREATE TABLE "PlantDept" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "area" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PlantDept_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PlantDept_name_key" ON "PlantDept"("name");

CREATE TABLE "PlantDeptPaper" (
    "id" SERIAL NOT NULL,
    "deptId" INTEGER NOT NULL,
    "line" TEXT NOT NULL,
    "dayPaper" BOOLEAN NOT NULL,
    "nightPaper" BOOLEAN NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PlantDeptPaper_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PlantDeptPaper_deptId_line_key" ON "PlantDeptPaper"("deptId", "line");
ALTER TABLE "PlantDeptPaper" ADD CONSTRAINT "PlantDeptPaper_deptId_fkey" FOREIGN KEY ("deptId") REFERENCES "PlantDept"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "PaperMachine" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "machineId" INTEGER,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PaperMachine_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PaperMachine_name_key" ON "PaperMachine"("name");
CREATE INDEX "PaperMachine_machineId_idx" ON "PaperMachine"("machineId");
ALTER TABLE "PaperMachine" ADD CONSTRAINT "PaperMachine_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "LineTarget" (
    "line" TEXT NOT NULL,
    "perDay" DOUBLE PRECISION,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "LineTarget_pkey" PRIMARY KEY ("line")
);

CREATE TABLE "LibComponent" (
    "id" SERIAL NOT NULL,
    "line" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "perUnit" DOUBLE PRECISION,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "LibComponent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LibComponent_line_name_key" ON "LibComponent"("line", "name");

CREATE TABLE "LibMtrItem" (
    "id" SERIAL NOT NULL,
    "item" TEXT NOT NULL,
    "component" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "LibMtrItem_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LibMtrItem_item_key" ON "LibMtrItem"("item");

CREATE TABLE "LibBomRoute" (
    "id" SERIAL NOT NULL,
    "bom" TEXT NOT NULL,
    "component" TEXT NOT NULL,
    "mo" TEXT NOT NULL,
    "decided" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "LibBomRoute_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LibBomRoute_bom_component_mo_key" ON "LibBomRoute"("bom", "component", "mo");

-- AlterTable
ALTER TABLE "Settings" ADD COLUMN "offDays" TEXT NOT NULL DEFAULT '0000100';

-- What the screens check, kept by the database too.
ALTER TABLE "PlantDept" ADD CONSTRAINT "PlantDept_check" CHECK (btrim("name") <> '' AND "area" IN ('TR', 'LV', ''));
ALTER TABLE "PlantDeptPaper" ADD CONSTRAINT "PlantDeptPaper_check" CHECK ("line" IN ('TX', 'MB', 'USS', 'PSS'));
ALTER TABLE "PaperMachine" ADD CONSTRAINT "PaperMachine_check" CHECK (btrim("name") <> '');
ALTER TABLE "LineTarget" ADD CONSTRAINT "LineTarget_check" CHECK ("line" IN ('TX', 'MB', 'USS', 'PSS') AND ("perDay" IS NULL OR "perDay" >= 0));
ALTER TABLE "LibComponent" ADD CONSTRAINT "LibComponent_check" CHECK ("line" IN ('TX', 'MB', 'USS', 'PSS') AND btrim("name") <> '' AND ("perUnit" IS NULL OR "perUnit" > 0));
ALTER TABLE "LibMtrItem" ADD CONSTRAINT "LibMtrItem_check" CHECK (btrim("item") <> '' AND btrim("component") <> '');
ALTER TABLE "LibBomRoute" ADD CONSTRAINT "LibBomRoute_check" CHECK (btrim("bom") <> '' AND btrim("component") <> '' AND btrim("mo") <> '');
ALTER TABLE "Settings" ADD CONSTRAINT "Settings_offDays_check" CHECK ("offDays" ~ '^[01]{7}$' AND "offDays" <> '1111111');

-- Every change in Change history (who, when, old -> new); the actor is named by the app (lib/db.ts AUDITED).
SELECT audit_table('PlantDept', 'id');
SELECT audit_table('PlantDeptPaper', 'id');
SELECT audit_table('PaperMachine', 'id');
SELECT audit_table('LineTarget', 'line');
SELECT audit_table('LibComponent', 'id');
SELECT audit_table('LibMtrItem', 'id');
SELECT audit_table('LibBomRoute', 'id');

-- The plant's settings hold no person's data: the API's SQL tool may read them.
GRANT SELECT ON TABLE public."PlantDept" TO ai_reader;
GRANT SELECT ON TABLE public."PlantDeptPaper" TO ai_reader;
GRANT SELECT ON TABLE public."PaperMachine" TO ai_reader;
GRANT SELECT ON TABLE public."LineTarget" TO ai_reader;
GRANT SELECT ON TABLE public."LibComponent" TO ai_reader;
GRANT SELECT ON TABLE public."LibMtrItem" TO ai_reader;
GRANT SELECT ON TABLE public."LibBomRoute" TO ai_reader;

-- ---- the copy: the Lists rows as the engine read them (LIST_COLS, lib/tracking/engine/inputs/tables.ts) ----
-- The rows counted (a voided or gone row is not), the header (the tab's first row) left out; a cell is its text, trimmed;
-- the first of two equal keys is kept, as the engine kept it.
CREATE TEMP TABLE lists_copy AS
SELECT r."rowNo" AS n, r."cells" AS c
FROM "TrackRow" r
WHERE r."tab" = 'lists' AND r."origin" <> 'sheet-gone' AND r."voidedAt" IS NULL
  AND r."rowNo" > (SELECT min(h."rowNo") FROM "TrackRow" h WHERE h."tab" = 'lists');

CREATE TEMP TABLE lists_cell AS
SELECT n, i, NULLIF(btrim(c ->> i), '') AS v FROM lists_copy, generate_series(0, 43) AS i;

-- the off days: the first row's mask (the settings row is made first where a database has none yet)
INSERT INTO "Settings" ("id") VALUES (1) ON CONFLICT ("id") DO NOTHING;
UPDATE "Settings" SET "offDays" = x.v
FROM (SELECT v FROM lists_cell WHERE i = 22 AND n = (SELECT min(n) FROM lists_copy)) x
WHERE "Settings"."id" = 1 AND x.v ~ '^[01]{7}$' AND x.v <> '1111111';

-- departments (cols 28, 29), in the Lists' order; a department only the paper list names comes after, with no area
INSERT INTO "PlantDept" ("name", "area", "sortOrder", "updatedAt")
SELECT d.v, CASE WHEN upper(coalesce(a.v, '')) IN ('TR', 'LV') THEN upper(a.v) ELSE '' END, d.n, CURRENT_TIMESTAMP
FROM lists_cell d LEFT JOIN lists_cell a ON a.n = d.n AND a.i = 29
WHERE d.i = 28 AND d.v IS NOT NULL
ORDER BY d.n
ON CONFLICT ("name") DO NOTHING;
INSERT INTO "PlantDept" ("name", "area", "sortOrder", "updatedAt")
SELECT d.v, '', 10000 + min(d.n), CURRENT_TIMESTAMP FROM lists_cell d
WHERE d.i = 40 AND d.v IS NOT NULL GROUP BY d.v
ON CONFLICT ("name") DO NOTHING;

-- expected papers (cols 40-43)
INSERT INTO "PlantDeptPaper" ("deptId", "line", "dayPaper", "nightPaper", "sortOrder", "updatedAt")
SELECT p."id", upper(l.v), lower(coalesce(dy.v, '')) = 'yes', lower(coalesce(nt.v, '')) = 'yes', d.n, CURRENT_TIMESTAMP
FROM lists_cell d
JOIN "PlantDept" p ON p."name" = d.v
JOIN lists_cell l ON l.n = d.n AND l.i = 41
LEFT JOIN lists_cell dy ON dy.n = d.n AND dy.i = 42
LEFT JOIN lists_cell nt ON nt.n = d.n AND nt.i = 43
WHERE d.i = 40 AND d.v IS NOT NULL AND upper(l.v) IN ('TX', 'MB', 'USS', 'PSS')
ORDER BY d.n
ON CONFLICT ("deptId", "line") DO NOTHING;

-- the machine names papers give (col 2), linked to the Plant setup machine named by its code ("Bodor 1 (B4-09)", "B5-24")
INSERT INTO "PaperMachine" ("name", "machineId", "sortOrder", "updatedAt")
SELECT x.v, (SELECT m."id" FROM "Machine" m WHERE lower(x.v) = lower(m."code") OR lower(x.v) LIKE '%(' || lower(m."code") || ')%' ORDER BY m."id" LIMIT 1), x.n, CURRENT_TIMESTAMP
FROM lists_cell x WHERE x.i = 2 AND x.v IS NOT NULL ORDER BY x.n
ON CONFLICT ("name") DO NOTHING;

-- daily targets (cols 17, 18): a blank target stays a line with none
INSERT INTO "LineTarget" ("line", "perDay", "sortOrder", "updatedAt")
SELECT upper(l.v), CASE WHEN t.v ~ '^[0-9]+(\.[0-9]+)?$' THEN t.v::double precision END, l.n, CURRENT_TIMESTAMP
FROM lists_cell l LEFT JOIN lists_cell t ON t.n = l.n AND t.i = 18
WHERE l.i = 17 AND upper(l.v) IN ('TX', 'MB', 'USS', 'PSS') ORDER BY l.n
ON CONFLICT ("line") DO NOTHING;

-- components: pieces per unit (cols 9-11) by line, then the TX parts (col 6) and the LV / MB parts (col 7) with none;
-- each in the order of its parts list
INSERT INTO "LibComponent" ("line", "name", "perUnit", "sortOrder", "updatedAt")
SELECT upper(l.v), p.v, CASE WHEN u.v ~ '^[0-9]+(\.[0-9]+)?$' AND u.v::double precision > 0 THEN u.v::double precision END,
  coalesce((SELECT min(o.n) FROM lists_cell o WHERE o.i = (CASE WHEN upper(l.v) = 'TX' THEN 6 ELSE 7 END) AND lower(o.v) = lower(p.v)), 1000 + l.n),
  CURRENT_TIMESTAMP
FROM lists_cell l JOIN lists_cell p ON p.n = l.n AND p.i = 10 LEFT JOIN lists_cell u ON u.n = l.n AND u.i = 11
WHERE l.i = 9 AND upper(l.v) IN ('TX', 'MB', 'USS', 'PSS') AND p.v IS NOT NULL ORDER BY l.n
ON CONFLICT ("line", "name") DO NOTHING;
INSERT INTO "LibComponent" ("line", "name", "perUnit", "sortOrder", "updatedAt")
SELECT 'TX', p.v, NULL, p.n, CURRENT_TIMESTAMP FROM lists_cell p
WHERE p.i = 6 AND p.v IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "LibComponent" c WHERE c."line" = 'TX' AND lower(c."name") = lower(p.v)) ORDER BY p.n
ON CONFLICT ("line", "name") DO NOTHING;
INSERT INTO "LibComponent" ("line", "name", "perUnit", "sortOrder", "updatedAt")
SELECT 'MB', p.v, NULL, p.n, CURRENT_TIMESTAMP FROM lists_cell p
WHERE p.i = 7 AND p.v IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "LibComponent" c WHERE c."line" IN ('MB', 'USS', 'PSS') AND lower(c."name") = lower(p.v)) ORDER BY p.n
ON CONFLICT ("line", "name") DO NOTHING;

-- MTR items (cols 25, 26)
INSERT INTO "LibMtrItem" ("item", "component", "sortOrder", "updatedAt")
SELECT lower(i.v), p.v, i.n, CURRENT_TIMESTAMP FROM lists_cell i JOIN lists_cell p ON p.n = i.n AND p.i = 26
WHERE i.i = 25 AND i.v IS NOT NULL AND p.v IS NOT NULL ORDER BY i.n
ON CONFLICT ("item") DO NOTHING;

-- paper BoM corrections (cols 35-38)
INSERT INTO "LibBomRoute" ("bom", "component", "mo", "decided", "updatedAt")
SELECT b.v, f.v, m.v, coalesce(w.v, ''), CURRENT_TIMESTAMP
FROM lists_cell b JOIN lists_cell f ON f.n = b.n AND f.i = 36 JOIN lists_cell m ON m.n = b.n AND m.i = 37
LEFT JOIN lists_cell w ON w.n = b.n AND w.i = 38
WHERE b.i = 35 AND b.v IS NOT NULL AND f.v IS NOT NULL AND m.v IS NOT NULL ORDER BY b.n
ON CONFLICT ("bom", "component", "mo") DO NOTHING;


-- Any change to these settings moves the inputs' stamp (TrackMeta.importedAt, lib/server/tracking.ts nextStamp's rule:
-- now, never behind the stamp it moves), so the engine's cached inputs are read again with it, whoever writes.
CREATE OR REPLACE FUNCTION track_settings_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "TrackMeta" SET "importedAt" = GREATEST(now() AT TIME ZONE 'UTC', "importedAt" + interval '1 millisecond') WHERE "id" = 1;
  RETURN NULL;
END $$;
CREATE TRIGGER "PlantDept_moves_inputs" AFTER INSERT OR UPDATE OR DELETE ON "PlantDept" FOR EACH STATEMENT EXECUTE FUNCTION track_settings_changed();
CREATE TRIGGER "PlantDeptPaper_moves_inputs" AFTER INSERT OR UPDATE OR DELETE ON "PlantDeptPaper" FOR EACH STATEMENT EXECUTE FUNCTION track_settings_changed();
CREATE TRIGGER "PaperMachine_moves_inputs" AFTER INSERT OR UPDATE OR DELETE ON "PaperMachine" FOR EACH STATEMENT EXECUTE FUNCTION track_settings_changed();
CREATE TRIGGER "LineTarget_moves_inputs" AFTER INSERT OR UPDATE OR DELETE ON "LineTarget" FOR EACH STATEMENT EXECUTE FUNCTION track_settings_changed();
CREATE TRIGGER "LibComponent_moves_inputs" AFTER INSERT OR UPDATE OR DELETE ON "LibComponent" FOR EACH STATEMENT EXECUTE FUNCTION track_settings_changed();
CREATE TRIGGER "LibMtrItem_moves_inputs" AFTER INSERT OR UPDATE OR DELETE ON "LibMtrItem" FOR EACH STATEMENT EXECUTE FUNCTION track_settings_changed();
CREATE TRIGGER "LibBomRoute_moves_inputs" AFTER INSERT OR UPDATE OR DELETE ON "LibBomRoute" FOR EACH STATEMENT EXECUTE FUNCTION track_settings_changed();
CREATE TRIGGER "Settings_offDays_moves_inputs" AFTER UPDATE OF "offDays" ON "Settings" FOR EACH STATEMENT EXECUTE FUNCTION track_settings_changed();
