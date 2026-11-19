# Audit log

**Every change to the plant's figures and accounts is written down by the database itself** (`AuditLog`, the `audit_rows` trigger of the `20261112043500_audit_log` migration).
An insert, an update or a delete on the Daily log's records, the orders, the returns, the accounts and the settings leaves one row: the table, the row's id, what it is about (an order's MO, an account's email), the changed columns, and the row as it was before and as it is after.
Because a trigger writes it, no path can skip it: a screen, the assistant, a sync, an import, a console.
The trigger fires once per statement with the rows it touched, so an import of a thousand orders is one pass.
The lines the log held on the tables removed with the old close-out log and material rules were cleared with those tables.
A change of `updatedAt` alone is not logged, nor are the stamps the settings' own jobs keep; a deleted row is kept whole in `before`, so it can be put back.
A password's hash is never copied: its change is logged by the column's name alone.
The trigger never fails the write it records — whatever goes wrong in it is a warning in the database's log.
The log is never trimmed and the app never writes or changes it; the assistant's read-only login cannot read it (`AI_PRIVATE_TABLES`).

**Who made the change comes from the app** (`lib/db.ts`).
The app's one database client sets the name for the write's own transaction (`app.actor`, read by the trigger): a write on its own becomes the name's statement and the write in one transaction, and a `$transaction` of either form has the name set first.
The name is the signed-in person's, or the person the assistant acts for, marked as its doing (`lib/server/auditActor.ts`).
The app's own work — the automations' tick, the hourly clock, the syncs — is signed "The app's clock" (`runAsSystem`), whoever's open page happened to send the tick; an automation still writes as its owner.
A write made outside the app (a script, a console) carries no name and reads "Not named".

**History, in the screens** (`components/HistoryModal.tsx`, `lib/domain/audit.ts`, tested).
On the Plan Tracker of both lines, right-click an order → **History**: everything the log holds on that MO — the order's own changes, its records on the Daily log and its returns, each followed through its whole life (a record first written on the BOM and put on the order later is all there) — the newest first.
On the Daily log every row has a History button for that one record.
On a Floor page a line's History lists the department's records on it from the Daily log itself, and marks from this log the ones changed or deleted since ([Daily worklists](04-daily-worklists.md)).
Each line says what happened in a sentence (Recorded 3 × TN at Welding · Closed the order · Put the order on hold), who and when, and for a change each field before and after.
The history starts when the log did: what was changed before it is not there, and the popup says since when it is kept.
It is read through `GET /api/history` (`lib/server/audit.ts`), which serves what the asking account's own screens show: an order's history with the Plan Tracker, a record's with the Daily log or the Plan Tracker, an order's customer with the Plan Tracker or the Orders Registry.
The accounts' and settings' history is not served there: it is on the admins' Change history.

**Change history, for the admins** (`/admin/history`, `components/AuditTrail.tsx`, `auditTrail` in `lib/server/audit.ts`).
Admin tools → **Change history** lists the whole log, the newest first, 200 lines a page: when, who, what kind of row, what it is about, and what changed.
It is narrowed in the address — by the kind of row, by added / changed / deleted, by a search in what the row is about and in who did it, and by dates — so the server reads only what is asked.
An admin reads the orders, the Daily log, the returns and the settings; the accounts' lines — and the past lines of the roles the app once had — are the owner's alone, like their page.

**A deleted row is put back from its line** (`lib/server/auditRestore.ts`, `restoreFromHistory`).
A line that deleted a Daily log record or an order carries **Restore** for an admin while the row is still gone — in a screen's History and on the Change history alike.
The row is written again under its own id, exactly as the log kept it (`restoreData` turns the logged row into the table's own columns).
A Daily log record goes back under its order's lock and only while the chain still holds with it; an order only while its MO is not in the registry again.
What an order's delete cleared beside it (worklist dates, pushes, machine placements, run order, queue notes) is not in the log and does not come back.
A return's rows are not put back from here (`restoreRefusal`): a return is recorded again.
The log says the row was put back, and by whom (`via` "restore", `runAsRestore`), not recorded anew.
