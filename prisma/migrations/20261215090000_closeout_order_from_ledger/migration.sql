-- #417: a Close-out row born of a daily-log closing (before 09-12) named its order only through that log's row
-- (ledgerId -> HandoverEntry). Trace and Closing read the order kept on the row (orderMo / orderItem), so copy it
-- onto every such row that has none yet, before the old daily log is dropped (#419). Fills blanks only: a row that
-- already names its order is left as it is.
UPDATE "CloseoutEntry" AS c
-- the order in its normal form, as every reader compares an MO (lib/domain/mo.ts normMo)
SET "orderMo" = upper(btrim(replace(h."mo", chr(160), ' '))), "orderItem" = h."item"
FROM "HandoverEntry" AS h
WHERE c."ledgerId" = h."id"
  AND c."orderMo" IS NULL
  AND h."mo" IS NOT NULL
  AND btrim(h."mo") <> '';
