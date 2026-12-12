-- The planning library's edit key (ADR 0043, #418): Beda 12-12, "admins only". A catalogue key, so the matrix checks it
-- like any other (docs/permissions.md); every admin holds it from the start, and the owner may give or take it.
UPDATE "User" SET "perms" = CASE WHEN "perms" = '' THEN 'planLibrary.edit' ELSE "perms" || ',planLibrary.edit' END
WHERE "isAdmin" = true AND ("perms" NOT LIKE '%planLibrary.edit%');
