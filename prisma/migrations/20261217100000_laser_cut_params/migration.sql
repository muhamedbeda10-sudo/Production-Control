-- Laser time from the machines' own parameters (#493, ADR 0057; Beda 12-12).
-- 1. The planning library's sixth table (ADR 0043): a laser's cut speed and time per pierce by material class and
--    thickness, as its Layer Setting screen shows them (02_Machines/laser_cut_params.csv).
-- 2. Each machine's cutting speed setting in Plant setup (% of the parameter speed, NULL = 100).
-- Expand only: nothing is dropped; "Sheet cut times" stays until its readers are gone.

-- CreateTable
CREATE TABLE "LibLaserCutParam" (
    "id" SERIAL NOT NULL,
    "ord" INTEGER NOT NULL,
    "machineCode" TEXT NOT NULL,
    "material" TEXT NOT NULL,
    "thkMm" DECIMAL(65,30) NOT NULL,
    "cutSpeedMmS" DECIMAL(65,30) NOT NULL,
    "pierceS" DECIMAL(65,30),
    "source" TEXT,
    "confidence" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LibLaserCutParam_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LibLaserCutParam_ord_idx" ON "LibLaserCutParam"("ord");

-- CreateIndex
CREATE UNIQUE INDEX "LibLaserCutParam_machineCode_material_thkMm_key" ON "LibLaserCutParam"("machineCode", "material", "thkMm");

-- AlterTable
ALTER TABLE "Machine" ADD COLUMN "cutSpeedPct" DOUBLE PRECISION;

-- What the screens check, kept by the database too.
ALTER TABLE "LibLaserCutParam" ADD CONSTRAINT "LibLaserCutParam_check" CHECK ("thkMm" > 0 AND "cutSpeedMmS" > 0 AND ("pierceS" IS NULL OR "pierceS" >= 0) AND "material" IN ('Carbon', 'Stainless'));
ALTER TABLE "Machine" ADD CONSTRAINT "Machine_cutSpeedPct_check" CHECK ("cutSpeedPct" IS NULL OR ("cutSpeedPct" > 0 AND "cutSpeedPct" <= 200));

-- Every change in Change history (who, when, old -> new); the actor is named by the app (lib/db.ts AUDITED).
SELECT audit_table('LibLaserCutParam', 'id');

-- The assistant may read the library (no person's data in it).
GRANT SELECT ON TABLE public."LibLaserCutParam" TO ai_reader;

-- ---- the seed: Beda's parameters of 12-12 (planner/02_Machines/laser_cut_params.csv) ----
-- The 6000W rows go on the plan code of asset B4-09 and the 3000W rows on that of B4-10 (20261204160000_plan_machine_codes:
-- Bodor 1 = the 6 kW, Bodor 2 = the 3 kW; a plan code changed on Plant setup since is followed), else on BOD1 / BOD2.
INSERT INTO "LibLaserCutParam" ("ord", "machineCode", "material", "thkMm", "cutSpeedMmS", "pierceS", "source", "confidence", "updatedAt")
SELECT v.ord, COALESCE(m."planCode", v.code), v.material, v.thk, v.speed, v.pierce, v.source, v.confidence, CURRENT_TIMESTAMP
FROM (VALUES
  (1, 'B4-09', 'BOD1', 'Carbon', 4, 33, 0.2, '6000W Layer Setting screen (Beda 12-12)', 'High'),
  (2, 'B4-09', 'BOD1', 'Carbon', 5, 40, 1, '6000W Layer Setting screen (Beda 12-12); pierce 0.6 + 0.4 s', 'High'),
  (3, 'B4-09', 'BOD1', 'Carbon', 8, 25, NULL, '6000W: same as 10 mm (Beda 12-12); piercing not read', 'Medium'),
  (4, 'B4-09', 'BOD1', 'Carbon', 10, 25, NULL, '6000W Layer Setting screen (Beda 12-12); piercing not read', 'High'),
  (5, 'B4-09', 'BOD1', 'Carbon', 16, 18, 4, '6000W Layer Setting screen (Beda 12-12); pierce 3 segments + blow', 'High'),
  (6, 'B4-09', 'BOD1', 'Carbon', 20, 17, 4, '6000W Layer Setting screen (Beda 12-12); pierce 3 segments + blow', 'High'),
  (7, 'B4-09', 'BOD1', 'Stainless', 5, 75, 1, '6000W Layer Setting screen (Beda 12-12); N2; pierce 0.8 s + 0.2 s blow', 'High'),
  (8, 'B4-10', 'BOD2', 'Carbon', 3, 35, 0.6, '3000W Layer Setting screen (Beda 12-12)', 'High'),
  (9, 'B4-10', 'BOD2', 'Carbon', 5, 26, 0.33, '3000W Layer Setting screen (Beda 12-12)', 'High')
) AS v(ord, asset, code, material, thk, speed, pierce, source, confidence)
LEFT JOIN "Machine" m ON m."code" = v.asset
ORDER BY v.ord
-- two assets on one plan code would put two rows on one key: the first stays, the deploy never stops on the seed
ON CONFLICT ("machineCode", "material", "thkMm") DO NOTHING;

-- The two Bodors really cut at 35 % of the parameter speed (Beda 12-12: a machine setting that cannot change for now);
-- changed on Plant setup like any figure of the machine.
UPDATE "Machine" SET "cutSpeedPct" = 35 WHERE "code" IN ('B4-09', 'B4-10') AND "cutSpeedPct" IS NULL;
