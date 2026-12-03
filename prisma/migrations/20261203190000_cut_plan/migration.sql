-- The machine plan: an accepted cutting plan from Planning, line by line on its machines, and what was cut of each line.

-- CreateTable
CREATE TABLE "CutPlan" (
    "id" SERIAL NOT NULL,
    "plannerPath" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "title" TEXT,
    "verdict" TEXT,
    "firstDay" TIMESTAMP(3) NOT NULL,
    "lastDay" TIMESTAMP(3) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "importedBy" TEXT,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualsSentAt" TIMESTAMP(3),
    "actualsSentBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CutPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CutPlanLine" (
    "id" SERIAL NOT NULL,
    "cutPlanId" INTEGER NOT NULL,
    "day" TIMESTAMP(3) NOT NULL,
    "dayLabel" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "planMachine" TEXT NOT NULL,
    "machineId" INTEGER,
    "model" TEXT NOT NULL,
    "mo" TEXT NOT NULL DEFAULT '',
    "item" TEXT NOT NULL,
    "part" TEXT NOT NULL,
    "partSize" TEXT NOT NULL DEFAULT '',
    "material" TEXT NOT NULL DEFAULT '',
    "thkMm" DOUBLE PRECISION,
    "sheetSize" TEXT NOT NULL DEFAULT '',
    "units" INTEGER NOT NULL DEFAULT 0,
    "qtyPcs" INTEGER NOT NULL,
    "sheets" DOUBLE PRECISION,
    "note" TEXT,
    "cutPcs" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "CutPlanLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CutPlanRecord" (
    "id" SERIAL NOT NULL,
    "lineId" INTEGER NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "qtyPcs" INTEGER NOT NULL,
    "sheets" DOUBLE PRECISION,
    "machineId" INTEGER,
    "createdBy" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CutPlanRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CutPlan_plannerPath_key" ON "CutPlan"("plannerPath");

-- CreateIndex
CREATE INDEX "CutPlan_active_firstDay_idx" ON "CutPlan"("active", "firstDay");

-- CreateIndex
CREATE INDEX "CutPlanLine_cutPlanId_day_idx" ON "CutPlanLine"("cutPlanId", "day");

-- CreateIndex
CREATE INDEX "CutPlanLine_machineId_day_idx" ON "CutPlanLine"("machineId", "day");

-- CreateIndex
CREATE INDEX "CutPlanLine_mo_item_idx" ON "CutPlanLine"("mo", "item");

-- CreateIndex
CREATE INDEX "CutPlanRecord_lineId_idx" ON "CutPlanRecord"("lineId");

-- CreateIndex
CREATE INDEX "CutPlanRecord_machineId_date_idx" ON "CutPlanRecord"("machineId", "date");

-- CreateIndex
CREATE INDEX "CutPlanRecord_date_idx" ON "CutPlanRecord"("date");

-- AddForeignKey
ALTER TABLE "CutPlanLine" ADD CONSTRAINT "CutPlanLine_cutPlanId_fkey" FOREIGN KEY ("cutPlanId") REFERENCES "CutPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CutPlanLine" ADD CONSTRAINT "CutPlanLine_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CutPlanRecord" ADD CONSTRAINT "CutPlanRecord_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "CutPlanLine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CutPlanRecord" ADD CONSTRAINT "CutPlanRecord_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE SET NULL ON UPDATE CASCADE;



-- Change history: the plan (import, close) and every cut recorded against it.
SELECT audit_table('CutPlan', 'plannerPath');
SELECT audit_table('CutPlanRecord', 'lineId');
