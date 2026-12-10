import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT, code, guard, ratchet, sourceFiles } from "./ratchet";

// Database (docs/database.md, #281): destructive migrations carry their marker, the schema follows its conventions,
// and recorded factory data is voided, never deleted (ADR 0007). Ratchets: today's exceptions are the baseline, which
// may only shrink. Foreign key indexes: tests/foreignKeyIndexes.test.ts (#292).

const MIGRATIONS = path.join(ROOT, "prisma/migrations");
const SCHEMA = readFileSync(path.join(ROOT, "prisma/schema.prisma"), "utf8");
// anywhere in a statement, so a DELETE in a DO block or a CTE counts too
const DESTRUCTIVE = /\b(?:DROP\s+(?:TABLE|TYPE|VIEW|MATERIALIZED\s+VIEW|SCHEMA|COLUMN|FUNCTION)|TRUNCATE|DELETE\s+FROM|RENAME\s+(?:COLUMN|TO)|ALTER\s+COLUMN[^;]*?\bTYPE)\b/i;
const MARKER = /^--\s*approved-destructive:\s*#\d+/m;

/** Destructive statements of a migration that has no `-- approved-destructive: #<issue>` line. */
function unapprovedDestructive(sql: string): number {
  if (MARKER.test(sql)) return 0;
  return sql.replace(/--[^\n]*/g, "").split(";").filter((s) => DESTRUCTIVE.test(s)).length;
}

/** Each model's body, by name. */
const MODELS = [...SCHEMA.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)].map(([, name, body]) => ({ name, body }));
const fieldsOf = (body: string) => [...body.matchAll(/^\s+(\w+)\s+[\w[\]?]+/gm)].map((m) => m[1]);
const perModel = (f: (m: { name: string; body: string }) => number) =>
  Object.fromEntries(MODELS.map((m) => [m.name, f(m)]).filter(([, n]) => (n as number) > 0));

// recorded factory data: rows the floor or the office recorded, which a mistake voids (ADR 0007, docs/database.md)
const RECORDED = ["TrackRow", "TrackRecording", "ShiftEntry", "MachineDowntime", "CloseoutEntry", "MoMaterialEntry", "MoMaterialEntryLine",
  "MoMaterialSpec", "SheetCutLog", "PartRecord", "HandoverEntry", "ReturnEntry", "BomPrepEvent", "AuditLog"];
const camel = (s: string) => s[0].toLowerCase() + s.slice(1);
const HARD_DELETE = new RegExp(String.raw`\.\s*(?:${RECORDED.map(camel).join("|")})\s*\.\s*delete(?:Many)?\(|\b[Dd][Ee][Ll][Ee][Tt][Ee]\s+[Ff][Rr][Oo][Mm]\s+"?(?:${RECORDED.join("|")})\b`, "g");

const check = guard("database");

describe("migrations (docs/database.md)", () => {
  it("a destructive statement needs `-- approved-destructive: #<issue>` in its migration", () => {
    const counts = Object.fromEntries(readdirSync(MIGRATIONS, { withFileTypes: true }).filter((d) => d.isDirectory())
      .map((d) => [d.name, unapprovedDestructive(readFileSync(path.join(MIGRATIONS, d.name, "migration.sql"), "utf8"))]).filter(([, n]) => (n as number) > 0));
    ratchet("database", "unapproved-destructive-migration", counts, "Expand, then contract; mark a destructive migration `-- approved-destructive: #<issue>` and take a backup before its deploy.");
  });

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
    ratchet("database", "model-without-createdAt", perModel(({ body }) => (fieldsOf(body).includes("createdAt") ? 0 : 1)), "Add `createdAt DateTime @default(now())`.");
  });
  it("every relation writes its onDelete", () => {
    ratchet("database", "relation-without-onDelete", perModel(({ body }) => [...body.matchAll(/@relation\(([^)]*)\)/g)].filter(([, a]) => /fields:/.test(a) && !/onDelete:/.test(a)).length),
      "Write onDelete (Cascade, Restrict or SetNull) on the relation.");
  });
  it("models are PascalCase and fields camelCase", () => {
    const bad = MODELS.filter((m) => !/^[A-Z][A-Za-z0-9]*$/.test(m.name)).map((m) => m.name)
      .concat(MODELS.flatMap((m) => fieldsOf(m.body).filter((f) => !/^[a-z][A-Za-z0-9]*$/.test(f)).map((f) => `${m.name}.${f}`)));
    expect(bad).toEqual([]);
  });
  it("the schema scan sees the models (sanity)", () => {
    expect(MODELS.map((m) => m.name)).toEqual(expect.arrayContaining(RECORDED));
    expect(fieldsOf(MODELS.find((m) => m.name === "TrackRow")!.body)).toContain("voidedAt");
  });
});

describe("recorded factory data is voided, never deleted (ADR 0007)", () => {
  check("hard-delete-recorded", sourceFiles(["app", "lib", "scripts"], /\.(ts|tsx|mts|mjs|js|cjs|sql)$/), HARD_DELETE, "Void the row (voidedAt, voidedBy, voidReason); never delete recorded data.");
  it("the delete scan matches (sanity)", () => {
    expect('await tx.trackRow.deleteMany({}); prisma.user.delete(); $executeRaw`delete from "ShiftEntry"`; tx\n  .closeoutEntry\n  .delete({})'.match(HARD_DELETE)).toHaveLength(3);
    expect(code("lib/server/tracking.ts")).toMatch(/voidedAt/);
  });
});
