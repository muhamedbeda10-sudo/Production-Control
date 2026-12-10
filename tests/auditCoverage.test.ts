import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { AUDITED_TABLES } from "@/lib/db";
import { AUDIT_TABLE_LABEL } from "@/lib/domain/audit";
import { code, ratchet, sourceFiles } from "./guards/ratchet";
import { MIGRATION_AUDITED_TABLES } from "./guards/migrations";

vi.mock("server-only", () => ({}));
const { AUDITED_BY_HAND } = await import("@/lib/server/audited");

// Every table is audited (docs/audit-log.md, #289): by the database's trigger (AUDITED_TABLES in lib/db.ts, which names
// the actor — the same list as the migrations' `audit_table` calls), by the app's one helper (audited(),
// lib/server/audited.ts), or it is on NOT_AUDITED below with why. NOT_AUDITED may only shrink (a ratchet: a table added
// to it fails, tests/guards/baseline/audit.json).

const NOT_AUDITED: Record<string, string> = {
  // a person's own session and preferences
  UserPref: "a person's own screen preferences, theirs alone",
  Session: "sign-in sessions: made and ended by signing in and out, the clock and the owner's switches (logged on User)",
  LoginFailure: "the sign-in throttle's counters (ADR 0009)",
  PushSubscription: "a device's push address, its owner's alone",
  PushKeys: "the server's push keys, made once",
  // the assistant's own records: append-only, private (lib/domain/ai.ts AI_PRIVATE_TABLES)
  AiConversation: "a person's chats with the assistant, append-only",
  AiMessage: "a chat's messages, append-only",
  AiFile: "files attached to a chat",
  AiUsage: "the assistant's meter: one row per call, never changed",
  AiFeedback: "a person's thumbs on an answer",
  AiInboxItem: "the assistant's notes to a person",
  AppEvent: "the app's event feed for automations, itself a log",
  AuditLog: "the audit log itself",
  // records that are their own history: append-only, each row with who and when
  TrackRecording: "one Confirm of papers with its files, who and when; its rows are logged (TrackRow)",
  TrackMeta: "the stamp of the inputs in force, moved by every logged recording",
  MtrSyncRun: "the MTR sync's run log, itself a log (ADR 0008)",
  ImportFile: "a file read, by its hash, with who and when; never changed",
  BomPrepEvent: "a BOM's drawing / nesting marks: never changed or deleted, the latest is its state",
  MoMaterialEntry: "material handed out: recorded with who and when, voided never deleted (ADR 0007)",
  MoMaterialEntryLine: "the lines of a material entry, kept with it",
  MaterialImport: "a material sheet upload, kept whole with who and when",
  MaterialRevision: "the material table's own history, line by line",
  MoMaterialBom: "an order's BOM from the material sheet, replaced by its upload (MaterialRevision)",
  MoMaterialBomLine: "the lines of an order's BOM, kept with it",
  ClosedBaseline: "Closing's frozen starting figures, taken once by a migration",
  ClosedBaselineRun: "when Closing's baseline was taken",
  ClosingCutover: "Closing's cutover figures, frozen once (#275)",
  ClosingCutoverRun: "when Closing's cutover was frozen",
  // the retired worklists' tables: nothing writes them any more
  QueueNote: "retired with the worklists: no write left",
  WorklistMachine: "retired with the worklists: no write left",
  ManualJob: "retired with the fabrication board: no write left",
  SheetCutLog: "retired with the fabrication board: no write left",
};

const MODELS = Prisma.dmmf.datamodel.models.map((m) => m.dbName ?? m.name);
const BY_HAND: string[] = Object.values(AUDITED_BY_HAND).flat();

describe("the audit log covers every table (docs/audit-log.md)", () => {
  it("AUDITED_TABLES (lib/db.ts) are the migrations' trigger tables that still exist", () => {
    const live = [...MIGRATION_AUDITED_TABLES].filter((t) => MODELS.includes(t)).sort();
    expect([...AUDITED_TABLES].sort()).toEqual(live);
  });

  it("every table is audited by a trigger, by audited(), or on NOT_AUDITED with why — exactly one", () => {
    const where = (t: string) => [AUDITED_TABLES.includes(t as never) && "trigger", BY_HAND.includes(t) && "audited()", t in NOT_AUDITED && "NOT_AUDITED"].filter(Boolean);
    expect(MODELS.map((t) => [t, where(t)]).filter(([, w]) => w.length !== 1)).toEqual([]);
    expect(Object.keys(NOT_AUDITED).filter((t) => !MODELS.includes(t)), "a table dropped since: take it off NOT_AUDITED").toEqual([]);
    expect(Object.entries(NOT_AUDITED).filter(([, why]) => !why.trim())).toEqual([]);
  });

  it("NOT_AUDITED only shrinks", () => {
    ratchet("audit", "not-audited", Object.fromEntries(Object.keys(NOT_AUDITED).map((t) => [t, 1])),
      "Audit the table (`audit_table` in a migration and AUDITED_TABLES, or audited()) instead of adding it to NOT_AUDITED.");
  });

  it("every audited table and entity reads by its name on Change history", () => {
    expect([...AUDITED_TABLES, ...Object.keys(AUDITED_BY_HAND)].filter((t) => !AUDIT_TABLE_LABEL[t])).toEqual([]);
  });

  it("each entity audited by hand is written by audited() somewhere", () => {
    const text = sourceFiles(["app", "lib"]).map(code).join("\n");
    expect(Object.keys(AUDITED_BY_HAND).filter((e) => !text.includes(`entity: "${e}"`))).toEqual([]);
  });

  it("the app writes the audit log through audited() only (one shape)", () => {
    const writers = sourceFiles(["app", "lib", "scripts"], /\.(ts|tsx|mts|mjs)$/).filter((f) => /\.auditLog\s*\.\s*create|INSERT\s+INTO\s+"AuditLog"/i.test(code(f)));
    expect(writers).toEqual(["lib/server/audited.ts"]);
  });
});
