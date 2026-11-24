-- Consumables is gone from the app (24 Nov 2026): the store's hand-outs,
-- their revisions and recipients, the catalogue and its limits with their
-- change history, the monthly headcount the per-worker limits were multiplied
-- by, and the painting lines' powder scrap with its revisions all go.
-- The accounts' consumables key and their switch for the screen go too.

UPDATE "User"
SET "perms" = array_to_string(array_remove(string_to_array("perms", ','), 'consumables.edit'), ',')
WHERE 'consumables.edit' = ANY(string_to_array("perms", ','));
UPDATE "User"
SET "hiddenTabs" = array_to_string(array_remove(string_to_array("hiddenTabs", ','), 'consumables'), ',')
WHERE 'consumables' = ANY(string_to_array("hiddenTabs", ','));

-- the tables, children first
DROP TABLE IF EXISTS "ConsumableIssueRevision";
DROP TABLE IF EXISTS "ConsumableIssueRecipient";
DROP TABLE IF EXISTS "ConsumableIssue";
DROP TABLE IF EXISTS "ConsumableLimit";
DROP TABLE IF EXISTS "ConsumableCatalogueChange";
DROP TABLE IF EXISTS "ConsumableItem";
DROP TABLE IF EXISTS "ConsumableHeadcount";
DROP TABLE IF EXISTS "PowderScrapRevision";
DROP TABLE IF EXISTS "PowderScrap";
