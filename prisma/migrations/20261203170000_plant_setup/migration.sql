-- Plant setup (Admin → Plant setup): the places of the plant, their work
-- centres and the machines in them, with what a plan needs to put work on a
-- machine, and the standing crew of each machine. Additive only: the Machine
-- list keeps its rows, ids, departments and kinds of work; every machine is
-- placed in the work centre of its department and kind.

CREATE TABLE "Site" (
  "id" SERIAL NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Site_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Site_code_key" ON "Site"("code");

CREATE TABLE "WorkCenter" (
  "id" SERIAL NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "siteId" INTEGER NOT NULL,
  "dept" TEXT NOT NULL,
  "center" TEXT NOT NULL DEFAULT '',
  "productLines" TEXT NOT NULL DEFAULT 'TR,LV',
  "active" BOOLEAN NOT NULL DEFAULT true,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "WorkCenter_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WorkCenter_code_key" ON "WorkCenter"("code");
CREATE INDEX "WorkCenter_siteId_idx" ON "WorkCenter"("siteId");
ALTER TABLE "WorkCenter" ADD CONSTRAINT "WorkCenter_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Machine" ADD COLUMN "workCenterId" INTEGER;
ALTER TABLE "Machine" ADD COLUMN "planCode" TEXT;
ALTER TABLE "Machine" ADD COLUMN "thkMinMm" DOUBLE PRECISION;
ALTER TABLE "Machine" ADD COLUMN "thkMaxMm" DOUBLE PRECISION;
ALTER TABLE "Machine" ADD COLUMN "productLines" TEXT NOT NULL DEFAULT 'TR,LV';
ALTER TABLE "Machine" ADD COLUMN "note" TEXT;
CREATE UNIQUE INDEX "Machine_planCode_key" ON "Machine"("planCode");
CREATE INDEX "Machine_workCenterId_idx" ON "Machine"("workCenterId");
ALTER TABLE "Machine" ADD CONSTRAINT "Machine_workCenterId_fkey" FOREIGN KEY ("workCenterId") REFERENCES "WorkCenter"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "WorkerMachine" (
  "id" SERIAL NOT NULL,
  "workerId" INTEGER NOT NULL,
  "machineId" INTEGER NOT NULL,
  "main" BOOLEAN NOT NULL DEFAULT false,
  "setBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WorkerMachine_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WorkerMachine_workerId_machineId_key" ON "WorkerMachine"("workerId", "machineId");
CREATE INDEX "WorkerMachine_machineId_idx" ON "WorkerMachine"("machineId");
-- a worker has at most one main machine
CREATE UNIQUE INDEX "WorkerMachine_one_main" ON "WorkerMachine"("workerId") WHERE "main";
ALTER TABLE "WorkerMachine" ADD CONSTRAINT "WorkerMachine_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "Worker"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WorkerMachine" ADD CONSTRAINT "WorkerMachine_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The plant as it stands: one place, a work centre per department and kind
-- of work the machines already carry, each machine placed in its own.
INSERT INTO "Site" ("code", "name", "sortOrder", "updatedAt") VALUES ('ATC', 'ATC plant', 1, CURRENT_TIMESTAMP);

INSERT INTO "WorkCenter" ("code", "name", "siteId", "dept", "center", "sortOrder", "updatedAt")
SELECT
  CASE WHEN m.dept = 'Cut' THEN 'CUT-' || upper(m.center)
       WHEN m.dept = 'ShotBlast' THEN 'SHOTBLAST'
       WHEN m.dept = 'Painting' THEN 'PAINTING'
       ELSE upper(m.dept) || CASE WHEN m.center <> '' THEN '-' || upper(m.center) ELSE '' END END,
  CASE m.center
       WHEN 'Cutting' THEN 'Laser & punch cutting'
       WHEN 'Tubes' THEN 'Tube laser'
       WHEN 'RollBlank' THEN 'Roll blanking'
       WHEN 'Bending' THEN 'Bending'
       WHEN 'Fins' THEN 'Fin folding'
       ELSE CASE m.dept WHEN 'ShotBlast' THEN 'Shot blast' WHEN 'Painting' THEN 'Paint lines' ELSE m.dept END END,
  (SELECT "id" FROM "Site" WHERE "code" = 'ATC'),
  m.dept, m.center,
  row_number() OVER (ORDER BY CASE m.dept WHEN 'Cut' THEN 1 WHEN 'Welding' THEN 2 WHEN 'ShotBlast' THEN 3 WHEN 'Painting' THEN 4 ELSE 5 END, min(m."sortOrder")),
  CURRENT_TIMESTAMP
FROM "Machine" m
GROUP BY m.dept, m.center;

UPDATE "Machine" m SET "workCenterId" = w."id"
FROM "WorkCenter" w WHERE w.dept = m.dept AND w.center = m.center;

-- what the cutting-plan library already says of a machine, where it names it
-- without doubt (02_Machines/machines.csv): the tube laser, the roll-blanking
-- line and the fin machine, and the cutting range of the Bodors and the fins
UPDATE "Machine" SET "planCode" = 'HEG' WHERE "code" = 'B4-18';
UPDATE "Machine" SET "planCode" = 'GR' WHERE "code" = 'B4-16';
UPDATE "Machine" SET "planCode" = 'FIN', "thkMinMm" = 1.2, "thkMaxMm" = 1.5 WHERE "code" = 'B5-02';
UPDATE "Machine" SET "thkMinMm" = 1, "thkMaxMm" = 16 WHERE "code" IN ('B4-10', 'B4-09');

-- every change to the plant's setup is in Change history
SELECT audit_table('Site', 'code');
SELECT audit_table('WorkCenter', 'code');
SELECT audit_table('Machine', 'code');
SELECT audit_table('WorkerMachine', 'machineId');
