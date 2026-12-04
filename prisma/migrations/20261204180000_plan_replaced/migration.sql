-- Spec #124 decisions 4 and 13: a newer plan covering a plan's days replaces
-- it (records go on the newer one), and the pieces the older one cut that no
-- complete unit used are carried onto the newer plan's lines.
ALTER TABLE "CutPlan" ADD COLUMN "replacedById" INTEGER;
ALTER TABLE "CutPlan" ADD COLUMN "replacedAt" TIMESTAMP(3);
ALTER TABLE "CutPlan" ADD COLUMN "carriedLogged" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "CutPlanLine" ADD COLUMN "carriedPcs" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "CutPlan" ADD CONSTRAINT "CutPlan_replacedById_fkey" FOREIGN KEY ("replacedById") REFERENCES "CutPlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- The planner's id of the plan (its run): it asks the actual cuts by it.
ALTER TABLE "CutPlan" ADD COLUMN "plannerPlanId" TEXT;
CREATE UNIQUE INDEX "CutPlan_plannerPlanId_key" ON "CutPlan"("plannerPlanId");

-- The machine plan that wrote a Daily log row, as a link (it was only named
-- in the row's note, "… (#id)"): filled once from those notes.
ALTER TABLE "HandoverEntry" ADD COLUMN "cutPlanId" INTEGER;
CREATE INDEX "HandoverEntry_cutPlanId_idx" ON "HandoverEntry"("cutPlanId");
ALTER TABLE "HandoverEntry" ADD CONSTRAINT "HandoverEntry_cutPlanId_fkey" FOREIGN KEY ("cutPlanId") REFERENCES "CutPlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;
UPDATE "HandoverEntry" h SET "cutPlanId" = p."id"
FROM "CutPlan" p
WHERE h."source" = 'cutplan' AND substring(h."note" from '\(#(\d+)\)')::int = p."id";
