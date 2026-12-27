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
  Session: "sign-in sessions: made and ended by signing in and out and the owner's switches (logged on User)",
  LoginFailure: "the sign-in throttle's counters (ADR 0009)",
  // the assistant's own records: append-only, private (lib/domain/ai.ts AI_PRIVATE_TABLES)
  AiFile: "photos sent to the API, kept 14 days",
  AssistantTalk: "a person's own talk with the assistant (ADR 0142), theirs alone; gone after 30 days unless pinned",
  AssistantAsk: "a question of such a talk and its answer: nothing of the factory's records",
  AssistantSpend: "what the assistant cost a day: counted up by the server alone",
  AuditLog: "the audit log itself",
  // records that are their own history: append-only, each row with who and when
  TrackMeta: "the stamp of the inputs in force, moved by every logged recording",
  MtrSyncRun: "the MTR sync's run log, itself a log (ADR 0008)",
  ErrorLog: "the app's own errors (ADR 0136), itself a log: written by the server alone, nothing of the factory's in it",
  ImportFile: "a file read, by its hash, with who and when; never changed",
  ClosingCutover: "Closing's cutover figures, frozen once (#275)",
  ClosingCutoverRun: "when Closing's cutover was frozen",
  // the facts (#974, ADR 0119): the engine's figures rebuilt from the audited inputs, never typed
  FactDay: "the facts' days: which inputs' stamp each was built from",
  FactStage: "the facts: the engine's MO stage figures per day, rebuilt from the audited inputs",
  FactPart: "the facts: the engine's part pieces per day, rebuilt from the audited inputs",
  FactPaper: "the facts: each Log row as the engine counted it per day, rebuilt from the audited inputs",
  FactShift: "the facts of a shift: the report day's headline per shift, rebuilt from the audited inputs",
  FactShiftStage: "the facts of a shift: pieces per day step per shift, rebuilt from the audited inputs",
  FactDept: "the facts of a shift: the Daily Report's department cells per shift, rebuilt from the audited inputs",
  FactMachine: "the facts of a shift: Machine Logs rows per shift, rebuilt from the audited inputs",
  FactRecord: "the facts of a shift: the Log rows behind each figure per shift, rebuilt from the audited inputs",
  FactAttendance: "the facts of a shift: department attendance per shift, rebuilt from the audited inputs",
  // the retired worklists' tables: nothing writes them any more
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
