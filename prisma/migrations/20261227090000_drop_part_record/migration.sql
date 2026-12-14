-- approved-destructive: #478
-- PartRecord is retired since 09-12 (the papers are the engine's TrackRow) and holds no row on the live database
-- (counted 14-12 through the API: 0), so nothing is lost and no backup is needed for it. Its past changes stay in
-- Change history; its audit triggers, grants and indexes go with the table.
DROP TABLE "PartRecord";
