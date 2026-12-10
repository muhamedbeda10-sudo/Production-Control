-- Read papers' key (report.record) joins the permission catalogue (#271, audit PERM-1): until now nobody could be
-- ticked for it, so it was every admin's. Every admin is ticked with it, as every admin was with every right; the
-- owner unticks whom it is not for. The owner holds it without a tick.
UPDATE "User" SET "perms" = CASE WHEN "perms" = '' THEN 'report.record' ELSE "perms" || ',report.record' END
WHERE "isAdmin" AND NOT ('report.record' = ANY (string_to_array(replace("perms", ' ', ''), ',')));
