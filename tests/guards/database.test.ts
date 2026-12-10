import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { code, filesIn, guard, ratchet, raw, sourceFiles } from "./ratchet";

// Database (docs/database.md, #281): destructive migrations carry their marker, the schema follows its conventions,
// and recorded factory data is voided, never deleted (ADR 0007). Ratchets: today's exceptions are the baseline, which
// may only shrink. The schema is read from the generated client's model (Prisma.dmmf). Foreign key indexes:
// tests/foreignKeyIndexes.test.ts (#292).

// anywhere in a statement, so a DELETE in a DO block or a CTE counts too
const DESTRUCTIVE = /\b(?:DROP\s+(?:TABLE|TYPE|VIEW|MATERIALIZED\s+VIEW|SCHEMA|COLUMN|FUNCTION)|TRUNCATE|DELETE\s+FROM|RENAME\s+(?:COLUMN|TO)|ALTER\s+COLUMN[^;]*?\bTYPE)\b/i;
const MARKER = /^--\s*approved-destructive:\s*#\d+/m;

/** Destructive statements of a migration that has no `-- approved-destructive: #<issue>` line. */
function unapprovedDestructive(sql: string): number {
  if (MARKER.test(sql)) return 0;
  return sql.replace(/--[^\n]*/g, "").split(";").filter((s) => DESTRUCTIVE.test(s)).length;
}

const MODELS = Prisma.dmmf.datamodel.models;
const perModel = (f: (m: (typeof MODELS)[number]) => number) => Object.fromEntries(MODELS.map((m) => [m.name, f(m)] as const).filter(([, n]) => n > 0));

// recorded factory data: rows the floor or the office recorded, which a mistake voids (ADR 0007, docs/database.md)
const RECORDED = ["TrackRow", "TrackRecording", "ShiftEntry", "MachineDowntime", "CloseoutEntry", "MoMaterialEntry", "MoMaterialEntryLine",
  "MoMaterialSpec", "SheetCutLog", "PartRecord", "HandoverEntry", "ReturnEntry", "BomPrepEvent", "AuditLog"];
const camel = (s: string) => s[0].toLowerCase() + s.slice(1);
const PRISMA_DELETE = new RegExp(String.raw`\.\s*(?:${RECORDED.map(camel).join("|")})\s*\.\s*delete(?:Many)?\(`, "g");
const SQL_DELETE = new RegExp(String.raw`\bDELETE\s+FROM\s+"?(?:${RECORDED.join("|")})\b`, "gi");
const hardDeletes = (text: string) => (text.match(PRISMA_DELETE) ?? []).length + (text.match(SQL_DELETE) ?? []).length;

const check = guard("database");

describe("migrations (docs/database.md)", () => {
  check("unapproved-destructive-migration", filesIn(["prisma/migrations"], /^migration\.sql$/), (f) => unapprovedDestructive(raw(f)),
    "Expand, then contract; mark a destructive migration `-- approved-destructive: #<issue>` and take a backup before its deploy.");

  it("the migration lint reads statements (sanity)", () => {
    expect(unapprovedDestructive('ALTER TABLE "A" DROP COLUMN "b";\nDROP TABLE "C";\nCREATE INDEX "i" ON "A"("x");')).toBe(2);
    expect(unapprovedDestructive('ALTER TABLE "A" ALTER COLUMN "b" SET DATA TYPE TEXT;\nALTER TABLE "A" ADD COLUMN "c" INT;')).toBe(1);
    expect(unapprovedDestructive('-- approved-destructive: #241\nDROP TABLE "C";')).toBe(0);
    expect(unapprovedDestructive('-- DROP TABLE "C" was considered\nDELETE FROM "X" WHERE false;')).toBe(1);
    expect(unapprovedDestructive('DROP VIEW "TrackRowLive";\nALTER TABLE "A" RENAME COLUMN "b" TO "c";\nDO $$ BEGIN DELETE FROM "T"; END $$;\nDROP INDEX "i";')).toBe(3);
  });
});

describe("schema conventions (docs/database.md)", () => {
  it("every model has createdAt", () => {
    ratchet("database", "model-without-createdAt", perModel((m) => (m.fields.some((f) => f.name === "createdAt") ? 0 : 1)), "Add `createdAt DateTime @default(now())`.");
  });
  it("every relation writes its onDelete", () => {
    ratchet("database", "relation-without-onDelete", perModel((m) => m.fields.filter((f) => f.relationFromFields?.length && !f.relationOnDelete).length),
      "Write onDelete (Cascade, Restrict or SetNull) on the relation.");
  });
  it("models are PascalCase and fields camelCase", () => {
    const bad = MODELS.filter((m) => !/^[A-Z][A-Za-z0-9]*$/.test(m.name)).map((m) => m.name)
      .concat(MODELS.flatMap((m) => m.fields.filter((f) => !/^[a-z][A-Za-z0-9]*$/.test(f.name)).map((f) => `${m.name}.${f.name}`)));
    expect(bad).toEqual([]);
  });
  it("every recorded model exists (sanity)", () => {
    expect(MODELS.map((m) => m.name)).toEqual(expect.arrayContaining(RECORDED));
  });
});

describe("recorded factory data is voided, never deleted (ADR 0007)", () => {
  check("hard-delete-recorded", sourceFiles(["app", "lib", "scripts"], /\.(ts|tsx|mts|mjs|js|cjs|sql)$/), (f) => hardDeletes(code(f)),
    "Void the row (voidedAt, voidedBy, voidReason); never delete recorded data.");
  it("the delete scan matches (sanity)", () => {
    expect(hardDeletes('await tx.trackRow.deleteMany({}); prisma.user.delete(); $executeRaw`delete from "ShiftEntry"`; tx\n  .closeoutEntry\n  .delete({})')).toBe(3);
  });
});
