-- #974 (ADR 0119): the facts, the engine's run of each recorded day flattened into rows that reports and SQL read.
-- Derived only: rebuilt by the app (lib/server/facts.ts) whenever the inputs move; nothing is typed into them. Add-only.

-- CreateTable
CREATE TABLE "FactDay" (
    "day" DATE NOT NULL,
    "ver" TIMESTAMP(3) NOT NULL,
    "engineVer" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ms" INTEGER NOT NULL,
    "rows" INTEGER NOT NULL,

    CONSTRAINT "FactDay_pkey" PRIMARY KEY ("day")
);

-- CreateTable
CREATE TABLE "FactStage" (
    "id" SERIAL NOT NULL,
    "day" DATE NOT NULL,
    "line" TEXT,
    "month" TEXT NOT NULL,
    "orderKey" TEXT NOT NULL,
    "mo" TEXT NOT NULL,
    "soi" TEXT NOT NULL,
    "fg" TEXT NOT NULL,
    "bom" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "planned" DOUBLE PRECISION NOT NULL,
    "orderDone" DOUBLE PRECISION,
    "achievement" DOUBLE PRECISION,
    "component" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "plan" DOUBLE PRECISION NOT NULL,
    "done" DOUBLE PRECISION NOT NULL,
    "left" DOUBLE PRECISION NOT NULL,
    "nextUnit" INTEGER,
    "madeDay" DOUBLE PRECISION NOT NULL,
    "madeNight" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FactStage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FactPart" (
    "id" SERIAL NOT NULL,
    "day" DATE NOT NULL,
    "line" TEXT,
    "month" TEXT NOT NULL,
    "orderKey" TEXT NOT NULL,
    "mo" TEXT NOT NULL,
    "fg" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "component" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "partsNo" INTEGER,
    "part" TEXT NOT NULL,
    "key" BOOLEAN NOT NULL,
    "perUnit" DOUBLE PRECISION NOT NULL,
    "needed" DOUBLE PRECISION NOT NULL,
    "done" DOUBLE PRECISION NOT NULL,
    "left" DOUBLE PRECISION NOT NULL,
    "next" DOUBLE PRECISION,
    "missing" BOOLEAN NOT NULL,
    "loose" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FactPart_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FactPaper" (
    "id" SERIAL NOT NULL,
    "day" DATE NOT NULL,
    "logRow" INTEGER NOT NULL,
    "rowNo" INTEGER,
    "shift" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "paperStage" TEXT NOT NULL,
    "machine" TEXT NOT NULL,
    "line" TEXT NOT NULL,
    "moWritten" TEXT NOT NULL,
    "fg" TEXT NOT NULL,
    "bom" TEXT NOT NULL,
    "partsNo" TEXT NOT NULL,
    "part" TEXT NOT NULL,
    "qty" DOUBLE PRECISION,
    "pieces" DOUBLE PRECISION NOT NULL,
    "check" TEXT NOT NULL,
    "counted" BOOLEAN NOT NULL,
    "mo" TEXT NOT NULL,
    "units" DOUBLE PRECISION,
    "unitsWith" DOUBLE PRECISION,
    "placed" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FactPaper_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FactStage_day_line_idx" ON "FactStage"("day", "line");

-- CreateIndex
CREATE INDEX "FactStage_mo_idx" ON "FactStage"("mo");

-- CreateIndex
CREATE INDEX "FactPart_day_line_idx" ON "FactPart"("day", "line");

-- CreateIndex
CREATE INDEX "FactPart_mo_idx" ON "FactPart"("mo");

-- CreateIndex
CREATE INDEX "FactPaper_day_idx" ON "FactPaper"("day");

-- CreateIndex
CREATE INDEX "FactPaper_mo_idx" ON "FactPaper"("mo");


-- The assistant and Hermes read them with query_database (the app's numbers, no rule repeated in SQL).
GRANT SELECT ON TABLE public."FactDay" TO ai_reader;
GRANT SELECT ON TABLE public."FactStage" TO ai_reader;
GRANT SELECT ON TABLE public."FactPart" TO ai_reader;
GRANT SELECT ON TABLE public."FactPaper" TO ai_reader;
