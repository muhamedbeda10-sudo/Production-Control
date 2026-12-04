-- The daily production report's key (spec #130): every admin is ticked with it,
-- as every admin was with every right; the owner unticks whom it is not for.
UPDATE "User" SET "perms" = CASE WHEN "perms" = '' THEN 'reports.daily' ELSE "perms" || ',reports.daily' END
WHERE "isAdmin" AND NOT ('reports.daily' = ANY (string_to_array(replace("perms", ' ', ''), ',')));
