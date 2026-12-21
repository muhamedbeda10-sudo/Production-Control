-- Beda 21-12: a Daily Report cell's pieces that made no whole unit, by MO (else BoM) and part, so a pcs figure opens
-- its own rows. Expand only; the next facts pass fills it (engine version moves).
ALTER TABLE "FactDept" ADD COLUMN "loose" JSONB NOT NULL DEFAULT '[]';
