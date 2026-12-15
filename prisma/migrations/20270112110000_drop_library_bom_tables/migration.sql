-- approved-destructive: #848
-- Beda 15-12: the Planning library keeps only the parts maps (and the gaps' temporary maps + the factory settings).
-- The transformer models and their cut parts leave the app (an Excel copy was taken first, in the project files), and
-- with them the library's gap notes that were about the cut parts; the "Temporary parts map" gap rows stay.
DELETE FROM "LibGap" WHERE "issue" NOT ILIKE 'Temporary parts map%';
DROP TABLE IF EXISTS "LibCutPart";
DROP TABLE IF EXISTS "LibModel";
