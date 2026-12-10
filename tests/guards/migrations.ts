import { filesIn, raw } from "./ratchet";

/** Every table a migration gives the audit trigger: `audit_table('X', …)`, or a trigger named "X_audit_del" (0_init's
 *  dump). A table dropped since is still listed: compare against the schema's models where that matters. The one
 *  reader of the migrations' triggers (tests/guards/database.test.ts, tests/auditCoverage.test.ts). */
export const MIGRATION_AUDITED_TABLES: ReadonlySet<string> = new Set(filesIn(["prisma/migrations"], /^migration\.sql$/)
  .flatMap((f) => [...raw(f).matchAll(/audit_table\('(\w+)'|"(\w+)_audit_del"/g)].map((m) => m[1] ?? m[2])));
