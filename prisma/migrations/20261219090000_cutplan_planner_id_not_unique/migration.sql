-- #566: the plan and then its nestings come onto the machines under the plan's id (ADR 0046, #429): one id, several
-- CutPlan rows (the newest replaces the one before). The unique index refused the nesting; a plain index keeps the
-- planner's actual-cuts query (planUnitsDone) fast.
DROP INDEX "CutPlan_plannerPlanId_key";
CREATE INDEX "CutPlan_plannerPlanId_idx" ON "CutPlan"("plannerPlanId");
