# Database

1. PascalCase models, camelCase fields; `createdAt` on every table, `updatedAt` on editable ones; every foreign key indexed; `onDelete` written on every relation.
2. `line` columns accept TR | LV | MB (ADR 0026).
3. Recorded factory data is voided (`voidedAt`, `voidedBy`, `voidReason`), never deleted (ADR 0007); config deletes are audited.
4. Migrations expand, then contract. A destructive statement (DROP TABLE / COLUMN, TRUNCATE, DELETE FROM, a type change) needs `-- approved-destructive: #<issue>` in its migration, and a backup before the deploy (noted on the deploy issue).
5. Every new table is GRANTed to `ai_reader` or listed as private (`lib/server/aiClosedTables.ts`).
6. Raw SQL on recorded rows reads the `TrackRowLive` view.

## Enforced by

- `tests/guards/migrationLint.test.ts`: destructive statements need the marker; today's are in the baseline.
- `tests/guards/schemaConventions.test.ts`: `createdAt`, indexed foreign keys, `onDelete` (ratchet).
- `tests/guards/noHardDelete.test.ts`: no `delete` / `deleteMany` on recorded models (ratchet).
- `tests/aiReader.test.ts` (grants).
