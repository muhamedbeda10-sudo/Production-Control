# The planner's library lives in its database; the CSVs are exports

Formerly D070 and D171 (updates D066).

The TX library (models, parts, sheets, machines, ...) is written only to the planner's SQLite database (`97_App/data/atc.db`), each write with actor and note in `audit_log` (the app, or `97_App/tools/db_write.py`). The library CSVs are generated, read-only exports, kept in git because the database is not: after a pull, the CSV is how a change reaches another machine. The sync is automatic and deterministic: same content = in sync (line endings ignored); a changed CSV with no database edit waiting is imported and audited; a CSV that went back to a content the database already replaced is older and is rewritten; both changed = conflict, resolved by Beda on the Database page, never silently.

## Considered Options

- Edit the CSVs by hand (the original setup): rejected, no audit and silent overwrites between the laptop and the server.
