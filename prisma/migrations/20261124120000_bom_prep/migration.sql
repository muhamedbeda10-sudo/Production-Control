-- A BOM's drawing and nesting on the Plan Tracker (both lines): every mark is
-- a row of its own, never changed or deleted — the BOM's state is its latest
-- row, the rows before it its history.

CREATE TABLE "BomPrepEvent" (
    "id" SERIAL NOT NULL,
    "line" TEXT NOT NULL DEFAULT 'TR',
    "bom" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "note" TEXT,
    "byId" INTEGER,
    "by" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BomPrepEvent_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "BomPrepEvent_state_check" CHECK ("state" IN ('none', 'drawing', 'nesting')),
    CONSTRAINT "BomPrepEvent_line_check" CHECK ("line" IN ('TR', 'LV'))
);

CREATE INDEX "BomPrepEvent_line_bom_id_idx" ON "BomPrepEvent"("line", "bom", "id");
