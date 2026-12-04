-- The shift a part record was made on (S9 day | S11 night), picked by the supervisor (spec #130).
ALTER TABLE "PartRecord" ADD COLUMN IF NOT EXISTS "shift" TEXT;
