# Audit log

1. A write to business data leaves an `AuditLog` row in the same transaction: who, when, entity, id, before, after, reason, line, via.
2. Today the database writes it (the `audit_rows` trigger, `prisma/migrations/*_audit_log`) for the trigger tables; `lib/db.ts` names the actor (`lib/server/auditActor.ts`). Target: the trigger tables listed once, the rest through one `audited(tx, ...)` helper (#289).
3. Settings, permissions and AI budgets are audited like data; a sync writes one row per changed row with its old values.
4. Tables left out are an explicit `NOT_AUDITED` list with reasons.
5. A recorded row is voided, never deleted (ADR 0007); its change history keeps `{ cells, file?, reason?, voided? }`. A recorded table a screen deletes from is a trigger table, so the deleted row stays in `AuditLog` (`docs/database.md` rule 3).
6. The audit log is read through `lib/domain/audit.ts` (sentences) and `components/AuditTrail.tsx`.

## Enforced by

- `tests/dbAuditActor.test.ts`, `tests/auditHistory.test.ts`; target `tests/auditCoverage.test.ts` (#289).
