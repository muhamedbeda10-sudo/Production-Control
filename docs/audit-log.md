# Audit log

1. A write to business data leaves an `AuditLog` row in the same transaction: who, when, entity, id, before, after, reason, line, via.
2. The trigger tables (`audit_table(...)` in a migration; the `audit_rows` trigger writes their rows) are listed once: `AUDITED_TABLES` in `lib/db.ts`, which names the actor of every write to them (`lib/server/auditActor.ts`). A test fails when that list and the migrations differ.
3. The trigger names a row by its table's one-column primary key (`id`, or the Planning library's `modelId`, `partId`, `thkMm`, `bandId`, #418). A write no trigger can log (a table without a one-column key, a batch replaced as one, the recorded rows) goes through `audited(tx, { entity, id, action, before, after, reason, line })` (`lib/server/audited.ts`), in the write's own transaction; its entities are `AUDITED_BY_HAND`. `before` / `after` are always an object (never a bare list); an update that changes nothing leaves no row. Nothing else writes `AuditLog`.
4. `reason` (why: a void's reason, the file an import came from) and `line` (TR | LV | MB) are columns of their own. The trigger takes the reason from `withAuditReason(reason, fn)` (`lib/db.ts`, wrapping the whole `$transaction`) and the line from the row's own `line` column.
5. Settings, permissions and AI settings and allowances are audited like data (owner-only on Change history); a sync writes one row per changed row with its old values; a secret column (a password's hash, the API key) is logged by its name only.
6. Tables left out are an explicit `NOT_AUDITED` list with reasons (`tests/auditCoverage.test.ts`); it may only shrink.
7. A recorded row is voided, never deleted (ADR 0007); its change history keeps `{ cells, file?, voided? }` and the reason in its column (rows logged before #289: `reason` inside `after`, the oldest bare cells). A recorded table a screen deletes from is a trigger table, so the deleted row stays in `AuditLog` (`docs/database.md` rule 3).
8. The audit log is read through `lib/domain/audit.ts` (sentences, labels, reason, line) and `components/AuditTrail.tsx` / `components/HistoryModal.tsx`.

## Enforced by

- `tests/auditCoverage.test.ts`: `AUDITED_TABLES` = the migrations' trigger tables; every table is a trigger table, audited by hand or on `NOT_AUDITED` (ratchet `tests/guards/baseline/audit.json`); `AuditLog` written by `audited()` only; a label for each.
- `tests/auditDb.test.ts` (a real database): actor, reason, line, secrets; `tests/dbAuditActor.test.ts`, `tests/auditHistory.test.ts`.
