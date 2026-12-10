-- Standard 11 (#292): every foreign key has an index that starts with its column, so a delete on the parent
-- (User, CutPlan) and the joins that follow the relation do not scan the child table. The review named six; three
-- of them went with their tables (20261212090000_drop_unused_tables), these are the rest. Additive only.

-- CreateIndex
CREATE INDEX "AiFeedback_userId_idx" ON "AiFeedback"("userId");

-- CreateIndex
CREATE INDEX "AiInboxItem_fromUserId_idx" ON "AiInboxItem"("fromUserId");

-- CreateIndex
CREATE INDEX "CutPlan_replacedById_idx" ON "CutPlan"("replacedById");

-- The three product lines (ADR 0026): a BOM prep mark may be on the meter boxes (MB) too. Widening only: every
-- row the old check let in still passes.
ALTER TABLE "BomPrepEvent" DROP CONSTRAINT "BomPrepEvent_line_check";
ALTER TABLE "BomPrepEvent" ADD CONSTRAINT "BomPrepEvent_line_check" CHECK ("line" IN ('TR', 'LV', 'MB'));
