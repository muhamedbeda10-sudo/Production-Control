-- approved-destructive: #591
-- No AI reads files in the app any more (Beda 13-12, #591): Record papers is typed by hand, a plan file goes in by its
-- layout. The switch "aiImports" ("AI reads files", ADR 0031) goes with it; its past switches stay in Change history.
DELETE FROM "FeatureFlag" WHERE "key" = 'aiImports';
