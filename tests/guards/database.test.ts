import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { code, filesIn, guard, ratchet, raw, sourceFiles } from "./ratchet";
import { MIGRATION_AUDITED_TABLES } from "./migrations";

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
const RECORDED = ["TrackRow", "TrackRecording", "MachineDowntime", "CloseoutEntry", "AuditLog"];
// ... or deletes into the audit log: its delete trigger keeps the row's old values (`audit_table`, docs/audit-log.md)
const AUDITED_DELETES = MIGRATION_AUDITED_TABLES;
const LOSES_DATA = RECORDED.filter((t) => !AUDITED_DELETES.has(t));
const camel = (s: string) => s[0].toLowerCase() + s.slice(1);
const PRISMA_DELETE = new RegExp(String.raw`\.\s*(?:${LOSES_DATA.map(camel).join("|")})\s*\.\s*delete(?:Many)?\(`, "g");
const SQL_DELETE = new RegExp(String.raw`\bDELETE\s+FROM\s+"?(?:${LOSES_DATA.join("|")})\b`, "gi");
// `// approved-delete: #<issue> <why>` on the line above lets the statement below it through (the first start's seed)
const APPROVED = /approved-delete:\s*#\d+/;
/** Deletes of recorded rows that lose them, in a file's code (its comments blanked); a statement under the marker is left out. */
function hardDeletes(rawText: string, text: string): number {
  const rawLines = rawText.split("\n");
  let at = 0;
  const lines = text.split("\n").map((l) => [at, (at += l.length + 1)] as const);
  let kept = text;
  rawLines.forEach((l, i) => {
    if (!APPROVED.test(l) || !lines[i + 1]) return;
    const from = lines[i + 1][0], to = kept.indexOf(";", from);
    const end = to < 0 ? kept.length : to;
    kept = kept.slice(0, from) + kept.slice(from, end).replace(/[^\n]/g, " ") + kept.slice(end);
  });
  return (kept.match(PRISMA_DELETE) ?? []).length + (kept.match(SQL_DELETE) ?? []).length;
}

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

// the old app's tables, dropped with #419 (and the feature flags', ADR 0105; the removed features' tables, #837; the WhatsApp door's and the app's events, #849): no read may come back (their history stays in AuditLog, read by its table name)
const OLD_TABLE = /\b(?:prisma|tx)\s*\.\s*(?:handoverEntry|masterOrder|queueNote|returnEntry|shiftEntry|closedBaseline(?:Run)?|aiSettings|aiAccess|aiConversation|aiMessage|aiUsage|aiFeedback|partRecord|plan|planOrder|planSchedule|worker|workerMachine|featureFlag|deptDayHours|worklistMachine|manualJob|sheetCutLog|materialImport|materialRevision|moMaterial(?:Bom|BomLine|Spec|Entry|EntryLine)|bomPrepEvent|aiInboxItem|pushSubscription|pushKeys|libModel|libCutPart|whatsAppMessage|waitingPaper|appEvent)\b|\bFROM\s+"(?:HandoverEntry|MasterOrder|QueueNote|ReturnEntry|ShiftEntry|ClosedBaseline(?:Run)?|AiSettings|AiAccess|AiConversation|AiMessage|AiUsage|AiFeedback|PartRecord|Plan|PlanOrder|PlanSchedule|Worker|WorkerMachine|FeatureFlag|DeptDayHours|WorklistMachine|ManualJob|SheetCutLog|MaterialImport|MaterialRevision|MoMaterial(?:Bom|BomLine|Spec|Entry|EntryLine)|BomPrepEvent|AiInboxItem|PushSubscription|PushKeys|LibModel|LibCutPart|WhatsAppMessage|WaitingPaper|AppEvent)"/g;

describe("the old app's tables (#419), the old chat's (#593) and ADR 0105: the feature flags' table", () => {
  check("old-app-table", sourceFiles(["app", "lib", "components", "scripts"], /\.(ts|tsx|mts|mjs|js|cjs)$/), (f) => (code(f).match(OLD_TABLE) ?? []).length,
    "The old app's tables are gone (#419), and the old chat's (#593): read the engine (TrackRow), Closing (CloseoutEntry.orderMo), AppState or the audit log instead.");
  it("the old-table scan matches (sanity)", () => {
    expect('await prisma.handoverEntry.count(); tx.shiftEntry.findMany(); SELECT 1 FROM "MasterOrder"; prisma.aiConversation.findMany(); FROM "AiUsage"; prisma.machine.count()'.match(OLD_TABLE)).toHaveLength(5);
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

describe("recorded factory data is voided or its delete audited, never lost (ADR 0007)", () => {
  check("hard-delete-recorded", sourceFiles(["app", "lib", "scripts"], /\.(ts|tsx|mts|mjs|js|cjs|sql)$/), (f) => hardDeletes(raw(f), code(f)),
    "Void the row (voidedAt, voidedBy, voidReason), or audit the table's deletes (`audit_table` in a migration); never lose recorded data.");
  it("the delete scan matches (sanity)", () => {
    const n = (t: string) => hardDeletes(t, t);
    expect(n('await tx.trackRow.deleteMany({}); prisma.user.delete(); $executeRaw`delete from "TrackRecording"`; tx\n  .trackRecording\n  .delete({})')).toBe(3);
    expect(n("// approved-delete: #341 the seed\nawait tx.trackRow.deleteMany({\n  where: {},\n});\nawait tx.trackRow.deleteMany({});")).toBe(1);
    // an audited table's delete keeps the row in the audit log
    expect([...AUDITED_DELETES]).toEqual(expect.arrayContaining(["CloseoutEntry", "MachineDowntime"]));
    expect(n("await prisma.closeoutEntry.deleteMany({ where: { id } });")).toBe(0);
  });
});
