-- approved-destructive: #850
-- One machine list (Beda 15-12, #850, ADR 0114): the plant's machines were kept twice, Plant setup's "Machine" (stops
-- are recorded on it) and Factory settings' "PaperMachine" (papers are checked against it). The one list is the names
-- papers write: a paper name linked to a machine gives that machine its name (its stops stay on it), each other paper
-- name becomes a machine, and a Plant machine no paper names leaves (Beda's card "يتشالوا": a stop on it is typed by
-- name). Places and work centres were read by the Plant setup screen alone: they leave with it. Back up the database
-- before the release (DEPLOY.md); the dropped rows' past changes stay in Change history.

-- Blanking is the roll blanking laser B4-16 (Beda 15-12): its three stops stay on it under the paper's name
UPDATE "PaperMachine" p SET "machineId" = m."id"
FROM "Machine" m
WHERE p."name" = 'Blanking' AND p."machineId" IS NULL AND m."code" = 'B4-16'
  AND NOT EXISTS (SELECT 1 FROM "PaperMachine" o WHERE o."machineId" = m."id");

-- a stop on a machine that leaves is kept as a stop typed by name (no stop is lost with its machine)
UPDATE "MachineDowntime" d SET
  "machineId" = NULL,
  "customName" = m."name" || ' (' || m."code" || ')',
  "customDept" = m."dept",
  "customCentre" = CASE
    WHEN m."dept" = 'Cut' AND m."center" IN ('Cutting', 'Tubes', 'RollBlank') THEN 'Cutting'
    WHEN m."dept" = 'Cut' AND m."center" IN ('Bending', 'Fins') THEN m."center"
    WHEN m."dept" IN ('Welding', 'ShotBlast', 'Painting') THEN m."dept"
    ELSE NULL END
FROM "Machine" m
WHERE d."machineId" = m."id" AND NOT EXISTS (SELECT 1 FROM "PaperMachine" p WHERE p."machineId" = m."id");

DELETE FROM "Machine" m WHERE NOT EXISTS (SELECT 1 FROM "PaperMachine" p WHERE p."machineId" = m."id");

ALTER TABLE "Machine" DROP CONSTRAINT "Machine_workCenterId_fkey";
DROP INDEX "Machine_workCenterId_idx";
ALTER TABLE "Machine" DROP COLUMN "note",
DROP COLUMN "productLines",
DROP COLUMN "workCenterId",
ALTER COLUMN "code" DROP NOT NULL,
ALTER COLUMN "dept" SET DEFAULT 'Cut',
ALTER COLUMN "center" SET DEFAULT 'Cutting';

-- a linked machine takes its paper name and place in the list (the first name, were two linked to one machine); the
-- tube and roll blanking lasers' centres were kinds of cutting
UPDATE "Machine" m SET
  "name" = p."name",
  "sortOrder" = p."sortOrder",
  "center" = CASE WHEN m."center" IN ('Tubes', 'RollBlank') THEN 'Cutting' ELSE m."center" END,
  "updatedAt" = now()
FROM (
  SELECT DISTINCT ON ("machineId") "machineId", "name", "sortOrder" FROM "PaperMachine"
  WHERE "machineId" IS NOT NULL ORDER BY "machineId", "sortOrder", "id"
) p
WHERE p."machineId" = m."id";
-- an asset code that only repeats the name says nothing (B4-05, B4-06)
UPDATE "Machine" SET "code" = NULL WHERE "code" = "name";

-- every other paper name is a machine of fabrication: a B5 press bends, the fin machine makes fins, the rest cut
INSERT INTO "Machine" ("name", "dept", "center", "active", "sortOrder", "updatedAt")
SELECT p."name", 'Cut',
  CASE WHEN p."name" ~ '^B5-' THEN 'Bending' WHEN p."name" ILIKE 'fin%' THEN 'Fins' ELSE 'Cutting' END,
  true, p."sortOrder", now()
FROM "PaperMachine" p
WHERE NOT EXISTS (SELECT 1 FROM "Machine" m WHERE m."name" = p."name")
ORDER BY p."sortOrder", p."id";

ALTER TABLE "MachineDowntime" DROP CONSTRAINT "MachineDowntime_machineId_fkey";
DROP TABLE "PaperMachine";
DROP TABLE "WorkCenter";
DROP TABLE "Site";

CREATE UNIQUE INDEX "Machine_name_key" ON "Machine"("name");
ALTER TABLE "Machine" ADD CONSTRAINT "Machine_name_check" CHECK (btrim("name") <> '');
-- a machine with stops is switched off, never deleted with them
ALTER TABLE "MachineDowntime" ADD CONSTRAINT "MachineDowntime_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- the machines are a setting the engine reads now (the papers' machine names): a change moves the inputs' stamp
CREATE TRIGGER "Machine_moves_inputs" AFTER INSERT OR UPDATE OR DELETE ON "Machine" FOR EACH STATEMENT EXECUTE FUNCTION track_settings_changed();

-- Change history names a machine by its name now (its code may be empty)
DROP TRIGGER "Machine_audit_ins" ON "Machine";
DROP TRIGGER "Machine_audit_upd" ON "Machine";
DROP TRIGGER "Machine_audit_del" ON "Machine";
SELECT audit_table('Machine', 'name');
