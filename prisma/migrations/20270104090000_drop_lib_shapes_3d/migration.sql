-- approved-destructive: #769
-- The 3D view left the app (Beda 14-12, #769, ADR 0099): nothing reads the Planning library's 3D shapes table any
-- more. Dropping it removes its audit trigger and its ai_reader grant with it.
DROP TABLE IF EXISTS "LibShape3d";
