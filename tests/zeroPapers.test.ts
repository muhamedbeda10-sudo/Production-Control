import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ExpectedPaper } from "@/lib/tracking/engine";
import { zeroCells } from "@/lib/tracking/zeroPapers";

// "No production" on Shifts (#269): the write under the tracking lock, the void path (never a delete), the refusal of a
// department with production rows — against an in-memory TrackRow / TrackMeta / AuditLog.

type Row = { id: number; tab: string; rowNo: number; cells: unknown[]; origin: string; voidedAt: Date | null; voidedBy?: string | null; voidReason?: string | null };
const h = vi.hoisted(() => ({
  db: { rows: [] as Row[], audit: [] as Record<string, unknown>[], meta: { importedAt: new Date(1000), rows: 0 } as { importedAt: Date; rows: number } | null, sql: [] as string[], nextId: 1, deleted: 0 },
  expected: [] as ExpectedPaper[],
  rd: 0,
  moveOnce: false,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/tracking", () => ({
  reportFor: async () => {
    const at = h.db.meta!.importedAt;
    if (h.moveOnce) { h.moveOnce = false; h.db.meta = { ...h.db.meta!, importedAt: new Date(at.getTime() + 5) }; } // a paper recorded meanwhile
    return { rd: h.rd, importedAt: at, out: { result: { papers: { expected: h.expected } } } };
  },
  papersOfDay: async () => [],
  trackingInputs: async () => ({ zero: h.db.rows.filter((r) => r.tab === "zero").map((r) => (r.voidedAt ? r.cells.map(() => "") : r.cells)) }),
  // as lib/server/tracking.ts: one transaction holding the tracking lock, given the stamp in force and the next one
  trackingWrite: async (w: (tx: unknown, s: { prev: number | null; now: Date }) => Promise<unknown>) => {
    const { prisma } = (await import("@/lib/db")) as unknown as { prisma: { $transaction: (f: (tx: Tx) => Promise<unknown>) => Promise<unknown> } };
    return prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${"TRACK_LOCK"})`;
      const m = await tx.trackMeta.findUnique();
      return w(tx, { prev: m ? m.importedAt.getTime() : null, now: new Date(Math.max(Date.now(), (m?.importedAt.getTime() ?? 0) + 1)) });
    });
  },
  inputsChanged: () => {},
}));
type Tx = { $executeRaw: (s: TemplateStringsArray, ...v: unknown[]) => Promise<number>; trackMeta: { findUnique: () => Promise<{ importedAt: Date } | null> } };
vi.mock("@/lib/db", () => {
  const db = h.db;
  const match = (r: Row, w: Record<string, unknown>) =>
    (w.tab === undefined || r.tab === w.tab) && (!("voidedAt" in w) || r.voidedAt === w.voidedAt) &&
    (!(w.origin as { not?: string } | undefined)?.not || r.origin !== (w.origin as { not: string }).not) &&
    (!(w.id as { in?: number[] } | undefined)?.in || (w.id as { in: number[] }).in.includes(r.id));
  const trackRow = {
    findMany: async ({ where }: { where: Record<string, unknown> }) => db.rows.filter((r) => match(r, where)).map((r) => ({ ...r })),
    aggregate: async ({ where }: { where: { tab: string } }) => ({ _max: { rowNo: db.rows.filter((r) => r.tab === where.tab && r.rowNo >= 1_000_000).reduce<number | null>((m, r) => Math.max(m ?? 0, r.rowNo), null) } }),
    create: async ({ data }: { data: Omit<Row, "id" | "voidedAt"> }) => { const r = { ...data, id: db.nextId++, voidedAt: null }; db.rows.push(r); return r; },
    updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Partial<Row> }) => { const hit = db.rows.filter((r) => match(r, where)); hit.forEach((r) => Object.assign(r, data)); return { count: hit.length }; },
    delete: async () => { db.deleted++; throw new Error("a recorded row is never deleted"); },
  };
  const tx = {
    $executeRaw: async (s: TemplateStringsArray, ...v: unknown[]) => { db.sql.push(s.join("?") + ` [${v.join(",")}]`); return 0; },
    trackRow,
    trackMeta: {
      findUnique: async () => (db.meta ? { ...db.meta } : null),
      update: async ({ data }: { data: { importedAt: Date; rows?: { increment: number } } }) => { db.meta = { importedAt: data.importedAt, rows: db.meta!.rows + (data.rows?.increment ?? 0) }; return db.meta; },
    },
    auditLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => { db.audit.push(data); return data; },
      createMany: async ({ data }: { data: Record<string, unknown>[] }) => { db.audit.push(...data); return { count: data.length }; },
    },
  };
  return { prisma: { trackRow, $transaction: async (f: (t: typeof tx) => Promise<unknown>) => f(tx) }, auditActorNow: async () => null, auditReasonNow: () => null };
});

import { saveNoProduction } from "@/lib/server/zeroPapers";
import { serialOf } from "@/lib/domain/dates";

const DAY = "2026-12-08", by = { id: 7, name: "Sara" };
const slot = (state: ExpectedPaper["day"]["state"], rows = 0) => ({ state, rows });

beforeEach(() => {
  h.db.rows = []; h.db.audit = []; h.db.sql = []; h.db.nextId = 1; h.db.deleted = 0; h.db.meta = { importedAt: new Date(1000), rows: 0 };
  h.rd = serialOf(DAY)!;
  h.moveOnce = false;
  h.expected = [
    { dept: "Shot Blasting", line: "TX", listed: true, day: slot("missing"), night: slot("notExpected") },
    { dept: "Welding TX", line: "TX", listed: true, day: slot("received", 4), night: slot("missing") },
    { dept: "USS/MB Painting", line: "MB", listed: true, day: slot("missing"), night: slot("missing") },
    { dept: "USS/MB Painting", line: "USS", listed: true, day: slot("missing"), night: slot("missing") },
  ];
});

describe("one line of a department that hands in a paper of each (#1457)", () => {
  const LV = { date: DAY, shift: "Day", dept: "USS/MB Painting", line: "LV" } as const;
  beforeEach(() => { h.expected[2] = { ...h.expected[2], day: slot("received", 15) }; });

  it("LV is marked beside the meter boxes' rows, written as the list writes the line, kept as an LV change", async () => {
    expect(await saveNoProduction({ ...LV, dept: "uss/mb painting", on: true }, by)).toEqual({ changed: true });
    expect(h.db.rows.map((r) => r.cells)).toEqual([zeroCells(DAY, "Day", "USS/MB Painting", "USS")]);
    expect(h.db.audit).toEqual([expect.objectContaining({ subject: `No production ${DAY} Day USS/MB Painting (LV)`, line: "LV" })]);
    expect(await saveNoProduction({ ...LV, on: true }, by)).toEqual({ changed: false });
  });

  it("the line with rows and the whole department are refused, and the free line is named", async () => {
    expect(await saveNoProduction({ ...LV, line: "MB", on: true }, by)).toEqual({ error: expect.stringMatching(/\(MB\) has 15 production rows/) });
    expect(await saveNoProduction({ ...LV, line: "", on: true }, by)).toEqual({ error: expect.stringMatching(/has 15 production rows.*LV has none/) });
    expect(await saveNoProduction({ ...LV, line: "TR", on: true }, by)).toEqual({ error: expect.stringMatching(/hands in no day paper of TR/) });
    expect(h.db.rows).toEqual([]);
  });

  it("taking one back leaves the other's mark and the whole department's", async () => {
    h.expected[2] = { ...h.expected[2], day: slot("missing") };
    for (const line of ["LV", "MB", ""] as const) expect(await saveNoProduction({ ...LV, line, on: true }, by)).toEqual({ changed: true });
    expect(await saveNoProduction({ ...LV, on: false }, by)).toEqual({ changed: true });
    expect(h.db.rows.map((r) => [r.cells[3], r.voidedAt === null])).toEqual([["USS", false], ["MB", true], ["", true]]);
    // the whole department is marked: its line is already
    expect(await saveNoProduction({ ...LV, on: true }, by)).toEqual({ changed: false });
  });

  it("a department of one line is marked whole whichever way it is asked, and taken back so", async () => {
    const one = { date: DAY, shift: "Day", dept: "Shot Blasting", line: "TR" } as const;
    await saveNoProduction({ ...one, on: true }, by);
    expect(h.db.rows[0].cells[3]).toBe("");
    expect(await saveNoProduction({ ...one, on: false }, by)).toEqual({ changed: true });
  });
});

describe("saveNoProduction", () => {
  it("a tick writes one Zero Papers app row under the tracking lock, audited, and moves the inputs' stamp", async () => {
    expect(await saveNoProduction({ date: DAY, shift: "Day", dept: "shot blasting", line: "", on: true }, by)).toEqual({ changed: true });
    expect(h.db.sql).toEqual(["SELECT pg_advisory_xact_lock(?) [TRACK_LOCK]"]);
    expect(h.db.rows).toEqual([expect.objectContaining({ tab: "zero", rowNo: 1_000_000, cells: zeroCells(DAY, "Day", "Shot Blasting"), origin: "app", recordedBy: "Sara", fromFile: "ticked on Shifts", voidedAt: null })]);
    expect(h.db.audit).toEqual([expect.objectContaining({ table: "TrackRow", action: "insert", actorId: 7, subject: `No production ${DAY} Day Shot Blasting`, after: { cells: zeroCells(DAY, "Day", "Shot Blasting") } })]);
    expect(h.db.meta).toEqual({ importedAt: expect.any(Date), rows: 1 });
    expect(h.db.meta!.importedAt.getTime()).toBeGreaterThan(1000);
    // ticked again: already so, nothing written
    expect(await saveNoProduction({ date: DAY, shift: "Day", dept: "Shot Blasting", line: "", on: true }, by)).toEqual({ changed: false });
    expect(h.db.rows).toHaveLength(1);
  });

  it("LV and MB: one tick covers the department's lines (line left blank)", async () => {
    expect(await saveNoProduction({ date: DAY, shift: "Night", dept: "USS/MB Painting", line: "", on: true }, by)).toEqual({ changed: true });
    expect(h.db.rows[0].cells).toEqual([serialOf(DAY), "Night", "USS/MB Painting", "", expect.any(String)]);
  });

  it("refuses a department with production rows on the shift, and one not on the list: nothing written", async () => {
    expect(await saveNoProduction({ date: DAY, shift: "Day", dept: "Welding TX", line: "", on: true }, by)).toEqual({ error: expect.stringMatching(/^Welding TX has 4 production rows recorded on this shift/) });
    expect(await saveNoProduction({ date: DAY, shift: "Night", dept: "Shot Blasting", line: "", on: true }, by)).toEqual({ error: expect.stringMatching(/no night paper/) });
    expect(h.db.rows).toEqual([]);
    expect(h.db.sql).toEqual([]);
  });

  it("an untick voids the row (kept, who and why), audited as a void, never deleted; the engine's inputs read it blank", async () => {
    await saveNoProduction({ date: DAY, shift: "Day", dept: "Shot Blasting", line: "", on: true }, by);
    expect(await saveNoProduction({ date: DAY, shift: "Day", dept: "Shot Blasting", line: "", on: false }, { id: 8, name: "Omar" })).toEqual({ changed: true });
    expect(h.db.deleted).toBe(0);
    expect(h.db.rows).toEqual([expect.objectContaining({ tab: "zero", cells: zeroCells(DAY, "Day", "Shot Blasting"), voidedAt: expect.any(Date), voidedBy: "Omar", voidReason: "No production unticked on Shifts" })]);
    expect(h.db.audit[1]).toEqual(expect.objectContaining({
      action: "update", actorId: 8, changed: ["voided"],
      before: { cells: zeroCells(DAY, "Day", "Shot Blasting") }, after: { cells: zeroCells(DAY, "Day", "Shot Blasting"), voided: true }, reason: "No production unticked on Shifts",
    }));
    // unticked again: nothing to void
    expect(await saveNoProduction({ date: DAY, shift: "Day", dept: "Shot Blasting", line: "", on: false }, by)).toEqual({ changed: false });
    // ticked again: a new row beside the voided one
    expect(await saveNoProduction({ date: DAY, shift: "Day", dept: "Shot Blasting", line: "", on: true }, by)).toEqual({ changed: true });
    expect(h.db.rows.map((r) => [r.rowNo, r.voidedAt === null])).toEqual([[1_000_000, false], [1_000_001, true]]);
  });

  it("checks again when the inputs moved between the check and the lock", async () => {
    h.moveOnce = true;
    expect(await saveNoProduction({ date: DAY, shift: "Day", dept: "Shot Blasting", line: "", on: true }, by)).toEqual({ changed: true });
    expect(h.db.sql).toHaveLength(2);
    expect(h.db.rows).toHaveLength(1);
  });
});
