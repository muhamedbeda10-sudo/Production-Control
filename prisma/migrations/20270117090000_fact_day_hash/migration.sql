-- #1187: a day's facts as one fingerprint (whole day, and its Day / Night facts): a build that comes out the same as the
-- stored rows keeps them and only moves the stamp. Expand only; the next pass fills them.
ALTER TABLE "FactDay" ADD COLUMN "hash" TEXT, ADD COLUMN "shiftHash" TEXT;
