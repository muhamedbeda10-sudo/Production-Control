-- Spec #124 decisions 4 and 13: a newer plan covering a plan's days replaces
-- it (records go on the newer one), and the pieces the older one cut that no
-- complete unit used are carried onto the newer plan's lines.
ALTER TABLE "CutPlan" ADD COLUMN "replacedById" INTEGER;
ALTER TABLE "CutPlan" ADD COLUMN "replacedAt" TIMESTAMP(3);
ALTER TABLE "CutPlan" ADD COLUMN "carriedLogged" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "CutPlanLine" ADD COLUMN "carriedPcs" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "CutPlan" ADD CONSTRAINT "CutPlan_replacedById_fkey" FOREIGN KEY ("replacedById") REFERENCES "CutPlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;
