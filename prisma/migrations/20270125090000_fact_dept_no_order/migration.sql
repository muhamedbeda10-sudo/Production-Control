-- The units of a Daily Report cell made of models with no order on the plans yet, per BoM and shift (ADR 0139).
-- Add only: the release before runs beside it. The stored days are written again by themselves (the engine's version moved).
ALTER TABLE "FactDept" ADD COLUMN "noOrder" JSONB NOT NULL DEFAULT '[]';
