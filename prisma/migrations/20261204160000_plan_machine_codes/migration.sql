-- Audit C1: the planner names a machine as a person reads it ("Bodor 1",
-- "Hegstar"); Plant setup keys it by the library's code (BOD1, HEG). Lines
-- brought in before the import read the name as the code: put them on the
-- code, then on the machine that holds it.
UPDATE "CutPlanLine" SET "planMachine" = CASE "planMachine"
  WHEN 'BODOR 1' THEN 'BOD1' WHEN 'BODOR LASER 1' THEN 'BOD1'
  WHEN 'BODOR 2' THEN 'BOD2' WHEN 'BODOR LASER 2' THEN 'BOD2'
  WHEN 'HEGSTAR' THEN 'HEG' WHEN 'FIN MACHINE' THEN 'FIN'
  ELSE "planMachine" END
WHERE "planMachine" IN ('BODOR 1', 'BODOR LASER 1', 'BODOR 2', 'BODOR LASER 2', 'HEGSTAR', 'FIN MACHINE');

UPDATE "CutPlanLine" l SET "machineId" = m."id"
FROM "Machine" m
WHERE l."machineId" IS NULL AND m."active" AND upper(m."planCode") = l."planMachine";
