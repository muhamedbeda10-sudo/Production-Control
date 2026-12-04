-- The ONE record of what a machine made, part by part (spec #124, phase 1).

-- CreateTable
CREATE TABLE "PartRecord" (
    "id" SERIAL NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "stage" TEXT NOT NULL,
    "line" TEXT NOT NULL DEFAULT 'TR',
    "machineId" INTEGER,
    "model" TEXT NOT NULL,
    "mo" TEXT NOT NULL DEFAULT '',
    "item" TEXT NOT NULL,
    "part" TEXT NOT NULL,
    "qty" INTEGER NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'good',
    "source" TEXT NOT NULL,
    "cutPlanLineId" INTEGER,
    "ref" TEXT,
    "note" TEXT,
    "createdBy" TEXT,

    CONSTRAINT "PartRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PartRecord_mo_item_stage_idx" ON "PartRecord"("mo", "item", "stage");

-- CreateIndex
CREATE INDEX "PartRecord_machineId_date_idx" ON "PartRecord"("machineId", "date");

-- CreateIndex
CREATE INDEX "PartRecord_date_idx" ON "PartRecord"("date");

-- CreateIndex
CREATE INDEX "PartRecord_cutPlanLineId_idx" ON "PartRecord"("cutPlanLineId");

-- CreateIndex
CREATE INDEX "PartRecord_model_item_part_idx" ON "PartRecord"("model", "item", "part");

-- AddForeignKey
ALTER TABLE "PartRecord" ADD CONSTRAINT "PartRecord_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartRecord" ADD CONSTRAINT "PartRecord_cutPlanLineId_fkey" FOREIGN KEY ("cutPlanLineId") REFERENCES "CutPlanLine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- what the machine plan recorded before: every record of pieces on a plan
-- line, as it was (the line's own machine when the record named none)
INSERT INTO "PartRecord" ("date", "at", "stage", "line", "machineId", "model", "mo", "item", "part", "qty", "kind", "source", "cutPlanLineId", "note", "createdBy")
SELECT r."date", r."at", 'Cut', COALESCE(o."line", 'TR'), COALESCE(r."machineId", l."machineId"), l."model", l."mo", l."item", l."part",
       r."qtyPcs", 'good', 'migrated', l."id", 'machine plan record #' || r."id" || COALESCE(' · ' || r."sheets"::text || ' sheet(s)', ''), r."createdBy"
FROM "CutPlanRecord" r
JOIN "CutPlanLine" l ON l."id" = r."lineId"
LEFT JOIN "MasterOrder" o ON o."mo" = l."mo"
ORDER BY r."id";

SELECT audit_table('PartRecord', 'part');
