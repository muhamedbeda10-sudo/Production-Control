import { readFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The hourly MTR sync (POST /api/tracking/mtr-sync): n8n's token, the two ways the rows come in (the app reads the MTR
// sheet itself, or n8n sends them), the write by key (only the 'mtr' rows taken from a sheet: inserted, updated in place,
// never deleted), every run logged (GET: the last 20), and the report recomputed at once after a write.

type Row = { id: number; tab: string; rowNo: number; cells: unknown; origin: string; voidedAt?: Date | null };
type Meta = { id: number; rd: number | null; shift: string; mtrError: boolean; source: string; rows: number; importedAt: Date; importedBy: string | null; mtrReadAt?: Date | null };
type Run = Record<string, unknown> & { id: number; at: Date };
type Where = Record<string, unknown>;

const h = vi.hoisted(() => ({
  db: { rows: [] as Row[], audit: [] as Record<string, unknown>[], meta: null as Meta | null, runs: [] as Run[], nextId: 1, logFails: false, allRowsLoads: 0, sql: [] as string[], locks: new Set<unknown>() },
  sheet: { raw: [] as unknown[][], shown: [] as unknown[][], fail: 0, gate: null as Promise<void> | null, reads: 0, throws: null as Error | null, realToken: false },
  settings: null as unknown, // the plant's settings Plant setup holds (ADR 0083); null = none
}));

/** Prisma's `where` as this code uses it: equal, { not }, { lt }, { in }, OR (a missing field = null). */
const matches = (r: Row, where: Where = {}): boolean => Object.entries(where).every(([k, v]) => {
  if (k === "OR") return (v as Where[]).some((w) => matches(r, w));
  const x = (r as unknown as Record<string, unknown>)[k] ?? null; // a field the fake's row lacks (voidedAt, changedAt) is null, as in the database
  if (v && typeof v === "object" && "not" in v) return x !== (v as { not: unknown }).not;
  if (v && typeof v === "object" && "in" in v) return (v as { in: unknown[] }).in.includes(x);
  if (v && typeof v === "object" && "lt" in v) return (x as number) < (v as { lt: number }).lt;
  return x === v;
});

vi.mock("server-only", () => ({}));
// the API's gate (ADR 0086): the token gives the account (Hermes); the right asked is mtr.sync
const api = vi.hoisted(() => ({ can: true, asked: [] as string[] }));
vi.mock("@/lib/server/access", () => ({ actorOf: (u: { id: number; name: string }) => ({ id: u.id, name: u.name }), userCan: (_u: unknown, a: string) => (api.asked.push(a), api.can), forbiddenText: (a: string) => `No right: ${a}` }));
vi.mock("@/lib/server/apiTokens", () => ({
  apiCall: async (_r: Request, fn: (u: unknown) => Promise<Response>) => fn({ id: 7, name: "Hermes" }),
  apiAnswer: (data: unknown, status = 200) => Response.json(data, { status }),
  apiRefusal: (status: number, code: string, error: string) => Response.json({ error, code }, { status }),
}));
// the plant's settings are tables of their own (ADR 0083): what this fake database holds of them
vi.mock("@/lib/server/plantSettings", async () => {
  const { NO_SETTINGS } = await import("@/lib/tracking/engine");
  return { plantSettings: async () => h.settings ?? NO_SETTINGS, seedPlantSettings: async () => false };
});
vi.mock("@/lib/db", () => {
  const { db } = h;
  const clone = <T,>(v: T): T => (v === undefined ? null : JSON.parse(JSON.stringify(v))) as T;
  const pick = (r: Row, select?: Record<string, boolean>) => (select ? Object.fromEntries(Object.keys(select).map((k) => [k, clone((r as unknown as Record<string, unknown>)[k])])) : clone(r));
  const trackRow = {
    findMany: async ({ where, select }: { where?: Where; select?: Record<string, boolean> }) => {
      if (!where || !("tab" in where) || (typeof where.tab === "object" && where.tab && "not" in where.tab)) db.allRowsLoads++; // the inputs loaded whole (lib/server/tracking.ts loadInputs: every tab but the old 'lists' rows)
      return db.rows.filter((r) => matches(r, where)).sort((a, b) => a.rowNo - b.rowNo).map((r) => pick(r, select));
    },
    update: async ({ where, data, select }: { where: { tab_rowNo: { tab: string; rowNo: number } }; data: { cells: unknown; origin?: string }; select?: Record<string, boolean> }) => {
      const r = db.rows.find((x) => x.tab === where.tab_rowNo.tab && x.rowNo === where.tab_rowNo.rowNo);
      if (!r) throw new Error("no such row");
      Object.assign(r, clone(data));
      return pick(r, select);
    },
    updateMany: async ({ where, data }: { where: Where; data: { origin: string } }) => {
      const hit = db.rows.filter((r) => matches(r, where));
      for (const r of hit) Object.assign(r, data);
      return { count: hit.length };
    },
    aggregate: async ({ where }: { where: Where }) => ({ _max: { rowNo: db.rows.filter((r) => matches(r, where)).reduce<number | null>((m, r) => (m === null || r.rowNo > m ? r.rowNo : m), null) } }),
    deleteMany: async ({ where }: { where: Where }) => {
      const n = db.rows.length;
      db.rows = db.rows.filter((r) => !matches(r, where));
      return { count: n - db.rows.length };
    },
    count: async ({ where }: { where: Where }) => db.rows.filter((r) => matches(r, where)).length,
    createMany: async ({ data }: { data: (Omit<Row, "id" | "origin"> & { origin?: string })[] }) => {
      for (const d of data) {
        if (db.rows.some((r) => r.tab === d.tab && r.rowNo === d.rowNo)) throw new Error(`unique (tab, rowNo): ${d.tab} ${d.rowNo}`);
        db.rows.push({ id: db.nextId++, ...clone(d), origin: d.origin ?? "sheet" });
      }
      return { count: data.length };
    },
  };
  const trackMeta = {
    findUnique: async () => (db.meta ? { ...db.meta } : null),
    update: async ({ data }: { data: Partial<Meta> & { rows?: { increment: number } } }) => {
      const { rows, ...rest } = data;
      db.meta = { ...db.meta!, ...rest, ...(rows ? { rows: db.meta!.rows + rows.increment } : {}) };
      return db.meta;
    },
    upsert: async ({ create, update }: { create: Meta; update: Partial<Meta> }) => (db.meta = db.meta ? { ...db.meta, ...update } : { ...create }),
  };
  const auditLog = { createMany: async ({ data }: { data: Record<string, unknown>[] }) => { db.audit.push(...clone(data)); return { count: data.length }; } };
  const mtrSyncRun = {
    create: async ({ data }: { data: Record<string, unknown> & { at: Date } }) => {
      if (db.logFails) throw new Error("the log table is not there");
      const r: Run = { ...clone(data), id: db.runs.length + 1, at: data.at };
      db.runs.push(r);
      return r;
    },
    findMany: async ({ take }: { take: number }) => [...db.runs].sort((a, b) => b.at.getTime() - a.at.getTime() || b.id - a.id).slice(0, take),
  };
  /** A transaction's advisory locks (xact: let go at its end); each statement kept in db.sql, the lock key with it. */
  const txOf = (held: Set<unknown>) => ({
    $executeRaw: async (sql: TemplateStringsArray, ...v: unknown[]) => {
      db.sql.push(sql.join("?") + ` [${v.join(",")}]`);
      return 0;
    },
    $queryRaw: async (sql: TemplateStringsArray, ...v: unknown[]) => {
      const q = sql.join("?");
      db.sql.push(q + ` [${v.join(",")}]`);
      if (!q.includes("pg_try_advisory_xact_lock")) throw new Error(`unexpected query ${q}`);
      if (db.locks.has(v[0])) return [{ ok: false }];
      db.locks.add(v[0]);
      held.add(v[0]);
      return [{ ok: true }];
    },
    trackRow, trackMeta, auditLog,
  });
  const meta = (m: Meta | null) => m && { ...m, importedAt: new Date(m.importedAt), mtrReadAt: m.mtrReadAt ? new Date(m.mtrReadAt) : m.mtrReadAt };
  return {
    auditActorNow: async () => null, auditReasonNow: () => null,
    prisma: {
      trackRow, trackMeta, mtrSyncRun,
      // the inputs loaded whole (loadInputs): a tab's rows as one JSON text, the gone rows and the old 'lists' left out
      $queryRaw: async (sql: TemplateStringsArray, ...[gone, lists]: unknown[]) => {
        if (!sql.join("?").includes(`"origin" <> ? AND "tab" <> ?`)) throw new Error(`unexpected query ${sql.join("?")}`);
        db.allRowsLoads++;
        const live = db.rows.filter((r) => r.origin !== gone && r.tab !== lists).sort((a, b) => a.rowNo - b.rowNo);
        return [...new Set(live.map((r) => r.tab))].map((tab) => ({ tab, rows: JSON.stringify(live.filter((r) => r.tab === tab).map((r) => [r.rowNo, r.cells, r.origin, null, r.voidedAt ? r.voidedAt.getTime() : null])) }));
      },
      // all or nothing, as a database transaction
      $transaction: async (f: (t: ReturnType<typeof txOf>) => Promise<unknown>) => {
        const before = clone({ rows: db.rows, meta: db.meta, audit: db.audit }), held = new Set<unknown>();
        try {
          return await f(txOf(held));
        } catch (e) {
          db.rows = before.rows;
          db.audit = before.audit;
          db.meta = meta(before.meta);
          throw e;
        } finally {
          for (const k of held) db.locks.delete(k);
        }
      },
    },
  };
});
vi.mock("@/lib/server/googleSheets", async (orig) => ({
  ...(await orig<typeof import("@/lib/server/googleSheets")>()),
  accessToken: async () => (h.sheet.realToken ? (await orig<typeof import("@/lib/server/googleSheets")>()).accessToken() : "token"),
  serviceAccountEmail: () => "atc-app@atc.iam.gserviceaccount.com",
  batchValues: async (_id: string, _t: string, _r: string[], render: string) => {
    h.sheet.reads++; // before any await: a read is counted in the test that made it
    const { SheetReadError } = await import("@/lib/server/googleSheets");
    if (h.sheet.gate) await h.sheet.gate;
    if (h.sheet.throws) throw h.sheet.throws;
    if (h.sheet.fail) throw new SheetReadError(`Reading the MTR sheet failed (${h.sheet.fail})`, h.sheet.fail);
    return [render === "UNFORMATTED_VALUE" ? h.sheet.raw : h.sheet.shown];
  },
}));

import { reportFor, saveInputs, saveMtrRows, trackingInputs } from "@/lib/server/tracking";
import { mtrFromBody, mtrKeyOf } from "@/lib/tracking/mtrSync";
import { inputsOfFile, toRows } from "@/lib/tracking/inputs";
import { dashView } from "@/lib/tracking/dashboard";
import { isoOf } from "@/lib/domain/dates";
import type { TrackInputs } from "@/lib/tracking/engine";
import { GET, POST } from "@/app/api/tracking/mtr-sync/route";
import * as V1 from "@/app/api/v1/mtr/route";

const TOKEN = "m".repeat(40);
const HEAD = ["Date", "Month ", "SOI#", "MSN#", "Product Name", "Product CODE", "MTR#", "MTR QTY", "MTR Status", "MO Number", " MO Status", "PP File Status"];
/** An MTR line; `n` makes its MTR# (and so its key) its own. */
const mtr = (day: number, qty = 5, n = day, soi = "S01408-1") => [day, "December Plan 2026", soi, "12006E18M15", "Tank", "FB-022", `SF01/INT/${n}`, qty, "Ready", ""];
const T0 = new Date("2026-12-09T19:28:23Z");
const mtrRows = () => h.db.rows.filter((r) => r.tab === "mtr" && r.origin === "sheet").sort((a, b) => a.rowNo - b.rowNo);
const stored = () => mtrRows().map((r) => r.cells);
const TEN = Array.from({ length: 10 }, (_, i) => mtr(46350 + i));
/** What the database holds (the rows, TrackMeta and the run log), to see that nothing was written. */
const snap = () => JSON.stringify({ rows: h.db.rows, meta: h.db.meta, runs: h.db.runs });
/** The tracking cache shared by the server's bundles (lib/server/tracking.ts S). */
const cache = () => (globalThis as { __tracking?: { cache: unknown; loading: unknown; trackerRows: unknown } }).__tracking!;

beforeEach(() => {
  vi.stubEnv("MTR_SYNC_TOKEN", TOKEN);
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  Object.assign(h.sheet, { fail: 0, raw: [], shown: [], gate: null, reads: 0, throws: null, realToken: false });
  h.db.sql = [];
  h.db.locks.clear();
  h.db.nextId = 1;
  h.db.runs = [];
  h.db.logFails = false;
  h.db.allRowsLoads = 0;
  const add = (tab: string, rowNo: number, cells: unknown, origin = "sheet") => h.db.rows.push({ id: h.db.nextId++, tab, rowNo, cells, origin });
  h.db.rows = [];
  h.db.audit = [];
  TEN.forEach((r, i) => add("mtr", i, r));
  add("log", 0, [46364, "Day", "Cutting"]);
  add("log", 1_000_000, [46365, "Day", "Cutting"], "app");
  add("plan:TX", 85, ["MO-NEW"], "app");
  h.db.meta = { id: 1, rd: 46364, shift: "Shift: Day + Night", mtrError: true, source: "file", rows: 13, importedAt: T0, importedBy: "the sheet's last state (09-12)" };
});

afterEach(() => {
  Object.assign(cache(), { cache: null, loading: null, trackerRows: null }); // and the background runs stop (S.cache !== held)
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** n8n's read times: each later than the last, all before the server's clock. */
let clock = 0;
const readAt = () => new Date((clock += 60_000)).toISOString();
/** A body as n8n sends it: when the rows were read, and the rows. */
const bodyOf = (rows: unknown[][], at = readAt()) => JSON.stringify({ readAt: at, rows: [HEAD, ...rows] });
/** A later moment for a run that reads the sheet itself (its read time: the clock, taken under the lock). */
const later = () => new Promise((r) => setTimeout(r, 2));
const goneRows = () => h.db.rows.filter((r) => r.tab === "mtr" && r.origin === "sheet-gone").sort((a, b) => a.rowNo - b.rowNo);
const key = (n: number) => `SF01/INT/${n} | S01408-1 | 12006E18M15 | Tank | FB-022`;
const qtyOf = (rows: unknown[][]) => rows.reduce<number>((t, c) => t + (c[7] as number), 0);

describe("saving the MTR rows by key", () => {
  const today = [...TEN, mtr(46365, 14), mtr(46365, 8, 46366)];
  /** Run n's read time (a run's `now` is the same here). */
  const t = (n: number) => new Date(Date.UTC(2026, 11, 10, 5, n));
  const at = t(0);
  const sync = (rows: unknown[][], n: number) => saveMtrRows(mtrFromBody({ rows: [HEAD, ...rows] }), t(n), t(n));

  it("inserts the new keys after the stored rows, moves TrackMeta and leaves the rest as it was", async () => {
    const others = h.db.rows.filter((r) => r.tab !== "mtr").map((r) => ({ ...r }));
    const r = await sync(today, 0);
    expect(r).toMatchObject({ read: 12, stored: 10, added: 2, changed: 0, gone: 0, revived: 0, missing: 0, badQty: 0, textDates: 0, written: true });
    expect(mtrRows().map((x) => [x.rowNo, x.id])).toEqual([...TEN.map((_, i) => [i, i + 1]), [10, 14], [11, 15]]); // the stored rows untouched
    expect(stored()).toEqual(today);
    expect(h.db.rows.filter((x) => x.tab !== "mtr")).toEqual(others);
    expect(h.db.meta).toEqual({ id: 1, rd: 46364, shift: "Shift: Day + Night", mtrError: false, source: "file", rows: 15, importedAt: at, importedBy: "mtr sync 2026-12-10 07:00", mtrReadAt: at });
  });

  it("writes no row when the sheet has not changed: only the read time moves on (the cache kept)", async () => {
    await sync(today, 0);
    const was = JSON.parse(snap()), loads = h.db.allRowsLoads;
    const r = await sync(today, 60);
    expect(r).toMatchObject({ read: 12, stored: 12, added: 0, changed: 0, gone: 0, missing: 0, written: false });
    expect(JSON.parse(snap())).toEqual({ ...was, meta: { ...was.meta, mtrReadAt: t(60).toISOString() } });
    expect(h.db.allRowsLoads).toBe(loads);
  });

  it("updates a corrected row in place, and makes a row the sheet no longer has gone: kept, listed, no longer counted", async () => {
    const next = [mtr(46350, 99), ...TEN.slice(1, 9), mtr(46365, 3)]; // row 0's qty corrected, row 9 gone, one new
    const r = await sync(next, 0);
    expect(r).toMatchObject({ read: 10, stored: 10, added: 1, changed: 1, gone: 1, revived: 0, missing: 1, written: true });
    expect(r.details).toEqual({
      added: [`${key(46365)} #1`],
      changed: [{ rowNo: 0, key: `${key(46350)} #1`, cols: ["H"] }],
      gone: [{ rowNo: 9, key: `${key(46359)} #1`, cells: TEN[9] }],
      revived: [],
      held: [],
      ahead: [],
      corrected: [],
      skipped: [],
    });
    expect(stored()).toEqual(next); // the live rows: the sheet's
    expect(goneRows().map((x) => [x.rowNo, x.id, x.cells])).toEqual([[9, 10, TEN[9]]]); // never deleted
    expect(h.db.meta!.rows).toBe(14);
    // the corrected row's old cells kept in Change history (REC-5)
    expect(h.db.audit).toEqual([{ table: "TrackRow", rowId: "1", action: "update", actorId: null, actorName: "MTR sync", via: null, subject: `MTR ${mtrKeyOf(next[0])}`, changed: ["H"], before: { cells: TEN[0] }, after: { cells: next[0] }, reason: "changed in the MTR sheet", line: "TR" }]);
  });

  it("revives a gone row in place when the sheet has it again, logged with the cells it had", async () => {
    const hundred = Array.from({ length: 100 }, (_, i) => mtr(46000 + i, 1, 500 + i)), less = hundred.filter((_, i) => i !== 9);
    h.db.rows = h.db.rows.filter((r) => r.tab !== "mtr");
    hundred.forEach((cells, i) => h.db.rows.push({ id: h.db.nextId++, tab: "mtr", rowNo: i, cells, origin: "sheet" }));
    const id = h.db.rows.find((r) => r.tab === "mtr" && r.rowNo === 9)!.id;
    expect(await sync(less, 0)).toMatchObject({ gone: 1, missing: 1 });
    const r = await sync(hundred, 1);
    expect(r).toMatchObject({ read: 100, stored: 99, added: 0, changed: 0, gone: 0, revived: 1, missing: 0, written: true });
    expect(r.details.revived).toEqual([{ rowNo: 9, key: `${key(509)} #1`, was: hundred[9], cols: [] }]);
    expect(h.db.rows.find((x) => x.tab === "mtr" && x.rowNo === 9)).toMatchObject({ id, origin: "sheet", cells: hundred[9] });
    expect(goneRows()).toEqual([]);
    // back with its quantity changed: the one row of its key, revived with the new cells
    await sync(less, 2);
    const seven = mtr(46009, 7, 509), q = await sync(hundred.map((c, i) => (i === 9 ? seven : c)), 3);
    expect(q.details.revived).toEqual([{ rowNo: 9, key: `${key(509)} #1`, was: hundred[9], cols: ["H"] }]);
    // revived as it was: no history row; revived with a new quantity: its old cells kept
    expect(h.db.audit.map((a) => [a.rowId, a.before, a.reason])).toEqual([[String(id), { cells: hundred[9] }, "back in the MTR sheet"]]);
    expect(stored()).toEqual(hundred.map((c, i) => (i === 9 ? seven : c)));
    expect(h.db.rows.filter((x) => x.tab === "mtr")).toHaveLength(100); // never a row deleted
  });

  it("never doubles a row, run after run, nor folds true duplicates", async () => {
    const dup = [...TEN, mtr(46365), mtr(46365)];
    for (let i = 0; i < 3; i++) await sync(dup, i);
    expect(stored()).toEqual(dup);
  });

  it("takes both lines' rows: none is left out", async () => {
    const both = [...today, mtr(46365, 3, 46367, "S01500-LV")];
    expect((await sync(both, 0)).read).toBe(13);
    expect(stored()).toEqual(both);
  });

  it("stores a text date as its day, sets a typo right from its MTR#, and takes no row it cannot count (its key held)", async () => {
    const text = (d: string, n: number, qty = 2) => [d, ...mtr(1, qty, n).slice(1)];
    const sheet = [...today, text("10-12-2026", 77), text("10-12-2062", 46365, 1), text("10-12-2031", 78)];
    const r = await sync(sheet, 0);
    expect(r).toMatchObject({ added: 4, textDates: 3, textDatesConverted: 1, datesCorrected: 1, datesSkipped: 1 });
    expect(stored().slice(-2).map((c) => (c as unknown[])[0])).toEqual([46366, 46365]);
    expect(r.details.corrected).toEqual([{ row: 16, mtr: "SF01/INT/46365", text: "10-12-2062", used: "2026-12-09", why: "2062-12-10 is after 2026-12-17; the other lines of SF01/INT/46365 are dated 2026-12-09" }]);
    expect(r.details.skipped).toEqual([{ row: 17, mtr: "SF01/INT/78", text: "10-12-2031", used: null, why: expect.stringMatching(/^2031-12-10 is after 2026-12-17; no other line of its MTR# is dated/) }]);
    expect(r.details.held).toEqual([{ row: 17, key: key(78), why: "no date the engine can count ('10-12-2031')" }]);
    // the same sheet an hour later: the same rows, nothing written
    expect(await sync(sheet, 60)).toMatchObject({ written: false, changed: 0, added: 0, datesCorrected: 1, datesSkipped: 1 });
  });

  // Codex's third review: a row held for a date after today + 7 is taken by a later day's run once the date is within
  // the window. Intended (a state change as days pass, not drift): the same sheet on the same day writes nothing.
  it("takes a row held for a date after today + 7 on the day it comes within the window, listed as dated ahead (no 'released' label: no run's holds are stored)", async () => {
    const sheet = [...today, mtr(46376, 4, 90)]; // dated 2026-12-20: after 2026-12-17 on 12-10, no other line to set it right
    const held = await sync(sheet, 0);
    expect(held).toMatchObject({ added: 2, datesSkipped: 1, written: true });
    expect(held.details.held).toEqual([{ row: expect.any(Number), key: key(90), why: "no date the engine can count ('46376')" }]);
    expect(held.details.ahead).toEqual([]);
    expect(await sync(sheet, 60)).toMatchObject({ written: false, added: 0 }); // the same sheet, the same day: no writes
    const day3 = 3 * 24 * 60; // 2026-12-13: today + 7 = 2026-12-20
    const r = await sync(sheet, day3);
    expect(r).toMatchObject({ added: 1, changed: 0, gone: 0, datesSkipped: 0, written: true });
    expect(r.details.held).toEqual([]);
    expect(r.details.ahead).toEqual([{ row: held.details.held[0].row, key: `${key(90)} #1`, date: "2026-12-20", why: "taken, dated 2026-12-20 (after today, within today + 7)" }]);
    expect(stored().at(-1)).toEqual(mtr(46376, 4, 90));
    const again = await sync(sheet, day3 + 60); // the same sheet, the same day: nothing written, nothing listed
    expect(again).toMatchObject({ written: false, added: 0, changed: 0 });
    expect(again.details.ahead).toEqual([]);
  });

  it("reads a stored text date as its day in place: the row's key kept, column A changed, nothing added", async () => {
    h.db.rows.find((x) => x.tab === "mtr" && x.rowNo === 3)!.cells = ["01-12-2026", ...TEN[3].slice(1)];
    const r = await sync([["01-12-2026", ...TEN[3].slice(1)], ...TEN.slice(0, 3), ...TEN.slice(4)], 0);
    expect(r).toMatchObject({ added: 0, changed: 1, gone: 0, textDatesConverted: 1 });
    expect(r.details.changed).toEqual([{ rowNo: 3, key: `${key(46353)} #1`, cols: ["A"] }]);
    expect(mtrRows()[3]).toMatchObject({ id: 4, cells: [46357, ...TEN[3].slice(1)] });
  });

  it("writes nothing when a guard refuses", async () => {
    const db = snap();
    await expect(sync(TEN.slice(0, 9), 0)).rejects.toMatchObject({ status: 422, reason: "below-98pct", counts: { read: 9, stored: 10, missing: 1 } });
    await expect(saveMtrRows(mtrFromBody({ rows: [HEAD.slice(1), ...today] }), at, at)).rejects.toMatchObject({ status: 422, reason: "header" });
    await expect(sync([], 0)).rejects.toMatchObject({ status: 422, reason: "empty" });
    // more than 10% of the rows the engine cannot count: 2 of 10
    await expect(sync(TEN.map((r, i) => (i < 2 ? [...r.slice(0, 7), "bad", ...r.slice(8)] : r)), 0)).rejects.toMatchObject({ status: 422, reason: "unreadable", counts: { badQty: 2 } });
    expect(snap()).toBe(db);
  });

  it("compares the rows read with the live rows only (the 98% guard): rows gone before count for nothing", async () => {
    const hundred = Array.from({ length: 100 }, (_, i) => mtr(46000 + i, 1, 500 + i));
    h.db.rows = h.db.rows.filter((r) => r.tab !== "mtr");
    hundred.forEach((cells, i) => h.db.rows.push({ id: h.db.nextId++, tab: "mtr", rowNo: i, cells, origin: i < 10 ? "sheet-gone" : "sheet" }));
    await expect(sync(hundred.slice(12), 0)).rejects.toMatchObject({ reason: "below-98pct", counts: { read: 88, stored: 90 } }); // 97.8% of the live
    expect(await sync(hundred.slice(11), 1)).toMatchObject({ read: 89, stored: 90, gone: 1, missing: 11, written: true }); // 98.9%
  });

  it("puts new rows after an app MTR row among the sheet's numbers, and refuses with no inputs yet", async () => {
    h.db.rows.push({ id: 99, tab: "mtr", rowNo: 10, cells: mtr(46365), origin: "app" });
    await sync(today, 0);
    expect(mtrRows().map((r) => r.rowNo)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12]);
    h.db.meta = null;
    await expect(sync(today, 1)).rejects.toMatchObject({ status: 409, reason: "no-inputs" });
  });

  // Codex's reviews 10-12: two rows of one key (10 and 20), the sheet drops the 10 and corrects the 20 to 25. A row kept
  // but counted made 45, then 35; the rows counted are the sheet's: 25
  it("counts what the sheet has, 25, whether the corrected row kept its date or not; the old rows kept, gone", async () => {
    const others = Array.from({ length: 98 }, (_, i) => mtr(46000 + i, 1, 500 + i));
    for (const day of [46365, 46370]) {
      h.db.rows = h.db.rows.filter((r) => r.tab !== "mtr");
      [...others.slice(0, 40), mtr(46364, 10, 1), mtr(46365, 20, 1), ...others.slice(40)].forEach((cells, i) => h.db.rows.push({ id: h.db.nextId++, tab: "mtr", rowNo: i, cells, origin: "sheet" }));
      h.db.meta!.mtrReadAt = null;
      const sheet = [...others.slice(0, 40), mtr(day, 25, 1), ...others.slice(40)];
      const r = await sync(sheet, 0);
      expect(r).toMatchObject({ read: 99, stored: 100, added: 1, changed: 0, gone: 2, written: true });
      expect(qtyOf(stored().filter((c) => (c as unknown[])[6] === "SF01/INT/1") as unknown[][])).toBe(25);
      expect(qtyOf(stored() as unknown[][])).toBe(qtyOf(sheet));
      expect(goneRows().map((x) => [x.rowNo, (x.cells as unknown[])[7]])).toEqual([[40, 10], [41, 20]]);
      expect(await sync(sheet, 1)).toMatchObject({ written: false });
    }
  });

  // Codex's re-review 10-12 (#4): 'bad' as a quantity overwrote a valid one
  it("never takes a quantity that is not a number over a stored one: the row kept live and as it was, counted and listed", async () => {
    const r = await sync(TEN.map((c, i) => (i === 2 ? [...c.slice(0, 7), "bad", ...c.slice(8)] : c)), 0);
    expect(r).toMatchObject({ badQty: 1, changed: 0, gone: 0, added: 0 });
    expect(r.details.held).toEqual([{ row: 5, key: `${key(46352)}`, why: "MTR QTY 'bad' is not a number" }]);
    expect(stored()).toEqual(TEN);
  });

  // Codex's review 10-12, MEDIUM 5: a number in column A was taken as a day, whatever it was
  it("never takes a number out of range as a stored row's date: the row kept as it was, the date listed", async () => {
    const sheet = TEN.map((r, i) => (i === 3 ? [20261210, ...r.slice(1)] : r));
    const r = await sync(sheet, 0);
    expect(r).toMatchObject({ changed: 0, datesSkipped: 1, textDates: 0 });
    expect(r.details.skipped).toEqual([{ row: 6, mtr: "SF01/INT/46353", text: "20261210", used: null, why: expect.stringMatching(/^20261210 is after 2026-12-17; no other line of its MTR# is dated/) }]);
    expect(r.details.held).toEqual([{ row: 6, key: key(46353), why: "no date the engine can count ('20261210')" }]);
    expect(mtrRows()[3].cells).toEqual(TEN[3]);
  });

  // Codex's reviews 10-12: rows read before a run taken never overwrite its rows, even after an unchanged one
  it("refuses rows read at or before the last run taken (409 stale), an unchanged run moving the mark too", async () => {
    await sync(today, 0);
    const db = snap();
    await expect(saveMtrRows(mtrFromBody({ rows: [HEAD, ...TEN, mtr(46366, 1)] }), t(10), new Date(t(0).getTime() - 1000))).rejects.toMatchObject({ status: 409, reason: "stale" });
    await expect(saveMtrRows(mtrFromBody({ rows: [HEAD, ...TEN, mtr(46366, 1)] }), t(10), t(0))).rejects.toMatchObject({ status: 409, reason: "stale" }); // the same time: refused
    expect(snap()).toBe(db);
    expect(await sync(today, 5)).toMatchObject({ written: false });
    expect(h.db.meta!.mtrReadAt).toEqual(t(5));
    await expect(saveMtrRows(mtrFromBody({ rows: [HEAD, ...TEN] }), t(10), t(3))).rejects.toMatchObject({ reason: "stale" }); // read before the unchanged run
    expect(stored()).toEqual(today);
    expect(await sync([...today, mtr(46366, 1)], 10)).toMatchObject({ written: true, added: 1 });
    expect(h.db.meta!.mtrReadAt).toEqual(t(10));
  });

  it("gives the engine the live rows only: a gone row is out of its inputs, back in when revived", async () => {
    const hundred = Array.from({ length: 100 }, (_, i) => mtr(46000 + i, i + 1, 500 + i));
    h.db.rows = h.db.rows.filter((r) => r.tab !== "mtr");
    hundred.forEach((cells, i) => h.db.rows.push({ id: h.db.nextId++, tab: "mtr", rowNo: i, cells, origin: "sheet" }));
    await sync(hundred.slice(1), 0);
    const inp = await trackingInputs();
    expect(inp!.mtr.filter((r) => r.some((c) => c !== ""))).toEqual(hundred.slice(1));
    expect(qtyOf(inp!.mtr)).toBe(qtyOf(hundred.slice(1))); // 5049, not 5050
    await sync(hundred, 1);
    expect((await trackingInputs())!.mtr.filter((r) => r.some((c) => c !== ""))).toEqual(hundred);
  });

  it("loads the inputs through the one rule (COUNTED + fromRows): a gone row out, a voided row blank in its place", async () => {
    h.db.rows.push({ id: h.db.nextId++, tab: "mtr", rowNo: 10, cells: mtr(46000, 99, 999), origin: "sheet-gone" });
    h.db.rows.find((r) => r.tab === "log" && r.rowNo === 1_000_000)!.voidedAt = new Date("2026-12-10T05:00:00Z");
    const inp = (await trackingInputs())!;
    expect(inp.mtr).toEqual(TEN);
    expect(inp.log).toEqual([[46364, "Day", "Cutting"], ["", "", ""]]);
  });
});

// Codex's reviews 10-12: the inputs replaced whole took no lock, and took the MTR sync's rows back to an older snapshot
describe("replacing the inputs whole (saveInputs)", () => {
  const T = new Date("2026-12-10T06:00:00Z");
  const inp = (mtrRows: unknown[][]) => ({ rd: 46364, shift: "Shift: Day", mtrError: false, plans: {}, mtr: mtrRows, log: [[46364, "Day", "Cutting"]] }) as unknown as TrackInputs;
  beforeEach(() => {
    h.db.meta!.mtrReadAt = T;
    h.db.rows.push({ id: 90, tab: "mtr", rowNo: 10, cells: mtr(46360), origin: "sheet-gone" });
    // a plan order added in the app refuses a reload (audit DATA-7, its own test below): these take the inputs without one
    h.db.rows = h.db.rows.filter((r) => !(r.origin === "app" && r.tab === "plan:TX"));
  });

  it("is refused, nothing written, while the app has added a plan order among the sheet's rows (audit DATA-7)", async () => {
    h.db.rows.push({ id: 91, tab: "plan:TX", rowNo: 85, cells: ["MO-NEW"], origin: "app" });
    const before = JSON.stringify(h.db.rows);
    await expect(saveInputs(inp(TEN), "file", "a test")).rejects.toThrow(/added to the plans in the app/);
    expect(JSON.stringify(h.db.rows)).toBe(before);
  });

  it("takes the inputs' lock first, as every other write of them", async () => {
    await saveInputs(inp(TEN), "file", "a test");
    expect(h.db.sql).toEqual(["SELECT pg_advisory_xact_lock(?) [7381001]"]);
  });

  it("keeps the MTR sync's rows (gone ones too) and its read time; the inputs' own MTR rows not taken", async () => {
    const before = h.db.rows.filter((r) => r.tab === "mtr").map((r) => ({ ...r }));
    expect(await saveInputs(inp([mtr(46001, 1)]), "file", "a test")).toEqual({ rows: 1, appRows: 1, mtrKept: 11 });
    expect(h.db.rows.filter((r) => r.tab === "mtr")).toEqual(before);
    expect(h.db.meta).toMatchObject({ mtrReadAt: T, rows: 13, source: "file", importedBy: "a test" });
    // the MTR rows' error flag is the sync's too: an import saying "MTR not linked" does not flag the sync's rows
    h.db.meta!.mtrError = false; // the sync's rows are in
    await saveInputs({ ...inp([]), mtrError: true }, "file", "a test");
    expect(h.db.meta).toMatchObject({ mtrError: false, mtrReadAt: T });
    await saveInputs({ ...inp([]), mtrError: true }, "file", "a test", { replaceMtr: true, mtrReadAt: null });
    expect(h.db.meta).toMatchObject({ mtrError: true, mtrReadAt: null });
  });

  it("replaces them only when told to, the read time then the inputs' own", async () => {
    const was = new Date("2026-12-09T19:00:00Z");
    expect(await saveInputs(inp([mtr(46001, 1), mtr(46002, 2)]), "file", "a test", { replaceMtr: true, mtrReadAt: was })).toEqual({ rows: 3, appRows: 1, mtrKept: 0 });
    expect(stored()).toEqual([mtr(46001, 1), mtr(46002, 2)]);
    expect(goneRows()).toEqual([]);
    expect(h.db.meta).toMatchObject({ mtrReadAt: was, rows: 4 });
    // the next sync is judged against the inputs' read time
    await expect(saveMtrRows(mtrFromBody({ rows: [HEAD, mtr(46001, 1), mtr(46002, 2)] }), T, new Date("2026-12-09T18:00:00Z"))).rejects.toMatchObject({ reason: "stale" });
  });
});

describe("the route", () => {
  const post = (opts: { auth?: string; body?: string } = {}) =>
    POST(new Request("https://x/api/tracking/mtr-sync", { method: "POST", headers: opts.auth ? { authorization: opts.auth } : {}, body: opts.body }));
  const get = (auth?: string) => GET(new Request("https://x/api/tracking/mtr-sync", { headers: auth ? { authorization: auth } : {} }));
  const ok = `Bearer ${TOKEN}`;
  beforeEach(() => {
    clock = Date.now() - 3_600_000;
  });

  it("is closed while MTR_SYNC_TOKEN is not set, and to a caller without it (nothing logged)", async () => {
    vi.stubEnv("MTR_SYNC_TOKEN", "");
    expect((await post({ auth: ok })).status).toBe(503);
    expect((await get(ok)).status).toBe(503);
    vi.stubEnv("MTR_SYNC_TOKEN", TOKEN);
    expect((await post()).status).toBe(401);
    expect((await post({ auth: `Bearer ${"x".repeat(40)}` })).status).toBe(401);
    expect((await post({ auth: TOKEN })).status).toBe(401);
    expect((await get(`Bearer ${"x".repeat(40)}`)).status).toBe(401);
    expect(stored()).toHaveLength(10);
    expect(h.db.runs).toEqual([]);
  });

  it("takes the rows n8n sends and logs the run", async () => {
    const res = await post({ auth: ok, body: bodyOf([...TEN, mtr(46365)]) });
    expect(res.status).toBe(200);
    const counts = { read: 11, stored: 10, added: 1, changed: 0, gone: 0, revived: 0, missing: 0, badQty: 0, textDates: 0, textDatesConverted: 0, datesCorrected: 0, datesSkipped: 0 };
    expect(await res.json()).toMatchObject({ ok: true, source: "body", result: "ok", ...counts, written: true, tookMs: expect.any(Number) });
    expect(h.db.runs).toEqual([expect.objectContaining({ source: "body", result: "ok", ...counts, message: null, details: { added: [`${key(46365)} #1`], changed: [], gone: [], revived: [], held: [], ahead: [], corrected: [], skipped: [] } })]);
  });

  it("logs the text dates read, corrected and left out, each with its sheet row, and the rows held", async () => {
    const res = await post({ auth: ok, body: bodyOf([...TEN, ["01-12-2026", ...mtr(1, 1, 46351).slice(1)], ["01-12-2039", ...mtr(1, 1, 7).slice(1)], ["", ...mtr(1, 1, 8).slice(1)], ...TEN.map((r) => mtr(r[0] as number, 1, 70 + (r[0] as number)))]) }); // 2 undated of 23: under 10%
    expect(res.status).toBe(200);
    expect(h.db.runs[0]).toMatchObject({ textDates: 3, textDatesConverted: 1, datesCorrected: 0, datesSkipped: 2, added: 11 });
    const details = h.db.runs[0].details as { skipped: unknown[]; held: unknown[] };
    expect(details.skipped).toEqual([
      { row: 14, mtr: "SF01/INT/7", text: "01-12-2039", used: null, why: expect.stringMatching(/^2039-12-01 is after/) },
      { row: 15, mtr: "SF01/INT/8", text: "", used: null, why: "no date" },
    ]);
    expect(details.held).toEqual([{ row: 14, key: key(7), why: "no date the engine can count ('01-12-2039')" }, { row: 15, key: key(8), why: "no date the engine can count ('')" }]);
  });

  it("logs a quantity that is not a number: counted, listed, the stored row kept", async () => {
    const res = await post({ auth: ok, body: bodyOf(TEN.map((c, i) => (i === 0 ? [...c.slice(0, 7), "8+2", ...c.slice(8)] : c))) });
    expect(await res.json()).toMatchObject({ ok: true, badQty: 1, changed: 0 });
    expect(h.db.runs[0]).toMatchObject({ badQty: 1, details: expect.objectContaining({ held: [{ row: 3, key: key(46350), why: "MTR QTY '8+2' is not a number" }] }) });
    expect(stored()).toEqual(TEN);
  });

  it("reads the MTR sheet itself with no body, dates as the sheet shows them; the same sheet again is 'unchanged'", async () => {
    h.sheet.raw = [HEAD, ...TEN.map((r) => [(r[0] as number) + 0.25, ...r.slice(1)])];
    h.sheet.shown = h.sheet.raw.map((r, i) => (i ? [`${i}-12-2026 06:00`, ...r.slice(1).map(String)] : r));
    expect(await (await post({ auth: ok })).json()).toMatchObject({ ok: true, source: "sheet", result: "ok", read: 10, added: 0, changed: 0, written: true }); // mtrError cleared
    const loads = h.db.allRowsLoads;
    await later();
    expect(await (await post({ auth: ok, body: "{}" })).json()).toMatchObject({ result: "unchanged", written: false });
    expect(h.db.allRowsLoads).toBe(loads); // nothing written: the cache kept
    expect(h.db.runs.map((r) => r.result)).toEqual(["ok", "unchanged"]);
  });

  it("names the service account to share the sheet with when Google refuses it, and logs the error", async () => {
    h.sheet.fail = 403;
    const res = await post({ auth: ok });
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ ok: false, result: "error", serviceAccount: "atc-app@atc.iam.gserviceaccount.com", error: expect.stringMatching(/share the sheet with atc-app@atc.iam.gserviceaccount.com/) });
    expect(h.db.runs).toEqual([expect.objectContaining({ source: "sheet", result: "error", message: expect.stringMatching(/Google answered 403/) })]);
  });

  it("answers a refusal or a bad body with its reason, writing nothing, and logs each", async () => {
    let res = await post({ auth: ok, body: bodyOf([mtr(46365)]) });
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ ok: false, result: "rejected:below-98pct", read: 1, stored: 10, missing: 10, error: expect.stringMatching(/fewer than 98%/) });
    res = await post({ auth: ok, body: JSON.stringify({ readAt: readAt(), rows: [["Date", "Month"], ...TEN] }) });
    expect(res.status).toBe(422);
    res = await post({ auth: ok, body: "not json" });
    expect(res.status).toBe(400);
    res = await post({ auth: ok, body: JSON.stringify({ readAt: readAt(), row: [] }) });
    expect(res.status).toBe(400);
    expect(stored()).toEqual(TEN);
    expect(h.db.runs.map((r) => r.result)).toEqual(["rejected:below-98pct", "rejected:header", "rejected:bad-body", "rejected:bad-body"]);
    expect(h.db.runs[0]).toMatchObject({ read: 1, stored: 10, added: null, changed: null, gone: null, missing: 10, textDates: 0, message: expect.stringMatching(/\(10 of the live rows stored are not in the sheet\)/) });
  });

  // Codex's review 10-12, HIGH 2: the sheet was read before the lock, and two runs could overlap
  it("reads the sheet under the sync's lock: a second run meanwhile is refused (409 busy), the first goes on", async () => {
    h.sheet.raw = [HEAD, ...TEN, mtr(46365)];
    h.sheet.shown = h.sheet.raw;
    let open = () => {};
    h.sheet.gate = new Promise<void>((r) => (open = r));
    const first = post({ auth: ok });
    await vi.waitFor(() => expect(h.sheet.reads).toBe(2));
    expect(h.db.sql[0]).toMatch(/^SELECT pg_try_advisory_xact_lock\(\?\) AS ok \[\d+\]$/); // taken before the read
    const second = await post({ auth: ok, body: bodyOf([...TEN, mtr(46366)], new Date().toISOString()) });
    expect(second.status).toBe(409);
    expect(await second.json()).toMatchObject({ ok: false, result: "rejected:busy" });
    open();
    expect(await (await first).json()).toMatchObject({ ok: true, source: "sheet", added: 1 });
    expect(stored()).toEqual([...TEN, mtr(46365)]);
    await later();
    expect(await (await post({ auth: ok })).json()).toMatchObject({ ok: true, result: "unchanged" }); // the lock let go
  });

  // Codex's reviews 10-12: n8n's rows read before those of the last run taken overwrote them
  it("needs n8n's readAt: none, a bad or a future one is a bad body; one at or before the last run taken is stale (409)", async () => {
    const rows = [HEAD, ...TEN, mtr(46365)];
    const send = (v: unknown) => post({ auth: ok, body: JSON.stringify(v === undefined ? { rows } : { readAt: v, rows }) });
    let res = await send(undefined);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ result: "rejected:bad-body", error: expect.stringMatching(/^readAt is required/) });
    expect((await send("yesterday")).status).toBe(400);
    // strict (Codex's third review): a number, a date only, no zone, an impossible day: each a bad body, nothing written
    for (const v of [0, "0", "2026-12-10", "2026-12-10T05:00:03", "2026-02-30T05:00:03Z", "2026-12-10T05:00Z", Date.now()]) {
      const r = await send(v);
      expect([v, r.status]).toEqual([v, 400]);
    }
    expect((await send(new Date(Date.now() + 3_600_000).toISOString())).status).toBe(400);
    const first = readAt();
    expect((await send(first)).status).toBe(200);
    res = await send(first); // the same read again
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ result: "rejected:stale", error: expect.stringMatching(/not after those of the last run taken/) });
    expect((await send(new Date(Date.parse(first) - 60_000).toISOString())).status).toBe(409);
    expect(await (await send(readAt())).json()).toMatchObject({ ok: true, result: "unchanged" });
    expect(h.db.runs.map((r) => r.result)).toEqual([...Array(10).fill("rejected:bad-body"), "ok", "rejected:stale", "rejected:stale", "unchanged"]);
  });

  // Codex's review 10-12, MEDIUM 4: no credential, nor a raw error's text, in the run log, the answer or the server's logs
  it("never echoes GOOGLE_SA_KEY: a key that is not JSON is named so, its text nowhere", async () => {
    h.sheet.realToken = true;
    vi.stubEnv("GOOGLE_SA_KEY", "SECRET-FRAGMENT-4f2a private key");
    const res = await post({ auth: ok });
    expect(res.status).toBe(503);
    const said = JSON.stringify([await res.json(), h.db.runs, vi.mocked(console.error).mock.calls, vi.mocked(console.warn).mock.calls, vi.mocked(console.log).mock.calls].map((x) => (x instanceof Error ? x.message : x)), (_k, v: unknown) => (v instanceof Error ? `${v.message} ${v.stack}` : v));
    expect(said).not.toMatch(/SECRET-FRAGMENT/);
    expect(h.db.runs[0]).toMatchObject({ result: "error", message: "GOOGLE_SA_KEY is not valid JSON: the app cannot read Google Sheets." });
  });

  it("logs and keeps no raw text of an unexpected error: its kind only", async () => {
    h.sheet.throws = Object.assign(new Error("invalid_grant for token ya29.SECRET-TOKEN-TEXT\n  and more of it: SECRET-TOKEN-TEXT"), { code: "E_GOOGLE" });
    const res = await post({ auth: ok });
    expect(res.status).toBe(500);
    const said = JSON.stringify([await res.json(), h.db.runs, vi.mocked(console.error).mock.calls], (_k, v: unknown) => (v instanceof Error ? `${v.message} ${v.stack}` : v));
    expect(said).not.toMatch(/SECRET-TOKEN-TEXT/);
    expect(h.db.runs[0]).toMatchObject({ result: "error", message: "Error E_GOOGLE (see the server's logs)" });
    expect(console.error).toHaveBeenCalledWith("mtr sync failed: Error E_GOOGLE", expect.stringMatching(/^\s+at /));
  });

  it("still syncs when the run cannot be logged", async () => {
    h.db.logFails = true;
    const res = await post({ auth: ok, body: bodyOf([...TEN, mtr(46365)]) });
    expect(res.status).toBe(200);
    expect(stored()).toHaveLength(11);
    expect(console.error).toHaveBeenCalledWith("[mtr sync: the run could not be logged]", expect.any(Error));
  });

  it("gives the last 20 runs, newest first", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      for (let i = 0; i < 22; i++) {
        vi.setSystemTime(new Date(Date.UTC(2026, 11, 10, i)));
        await post({ auth: ok, body: bodyOf(TEN, new Date().toISOString()) });
      }
    } finally {
      vi.useRealTimers();
    }
    const res = await get(ok);
    const { runs } = await res.json();
    expect(runs).toHaveLength(20);
    expect(runs[0]).toMatchObject({ result: "unchanged", read: 10, stored: 10, at: "2026-12-10T21:00:00.000Z" });
    expect(runs[19].at).toBe("2026-12-10T02:00:00.000Z");
  });
});

describe("after a write, the report is recomputed at once (the Dashboard's 'Supplied to Area 2')", () => {
  it("drops the cache and loads the new rows straight away; the next screen's run counts them", async () => {
    // the planning sheet's last state (the real inputs: 9,241 MTR rows) in the database
    const inp: TrackInputs = inputsOfFile(JSON.parse(gunzipSync(readFileSync(path.join(process.cwd(), "data/tracking/sheet-final-2026-12-09.json.gz"))).toString("utf8")));
    const { meta, rows } = toRows(inp);
    h.settings = inp.settings;
    h.db.rows = rows.map((r, i) => ({ id: i + 1, tab: r.tab, rowNo: r.rowNo, cells: r.cells, origin: "sheet" }));
    h.db.nextId = rows.length + 1;
    h.db.meta = { id: 1, rd: meta.rd === "" ? null : meta.rd, shift: meta.shift, mtrError: meta.mtrError, source: "file", rows: rows.length, importedAt: T0, importedBy: "the sheet's last state (09-12)" };
    vi.stubEnv("NEXT_RUNTIME", "nodejs"); // as in the server: a write warms the cache at once

    const before = await reportFor();
    expect(before).not.toBeNull();
    const rd = before!.rd!;
    const supplied = (rep: typeof before) => dashView(rep!.out, null).day;
    const was = supplied(before);
    expect(h.db.allRowsLoads).toBe(1);

    // the MTR sheet: the same rows, and two new MTR lines supplied on the report day (7 + 4 pieces)
    const sheet = inp.mtr.filter((r) => r.some((c) => c !== ""));
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-10T05:00:00Z")); // 'today' for the text dates: row 717 (23-12-2026) is a typo until 16-12
    const res = await POST(new Request("https://x/api/tracking/mtr-sync", { method: "POST", headers: { authorization: `Bearer ${TOKEN}` }, body: JSON.stringify({ readAt: "2026-12-10T04:59:00Z", rows: [HEAD, ...sheet, mtr(rd, 7, 90001), mtr(rd, 4, 90002)] }) }));
    // the sheet's 424 text dates (the inputs of 09-12 hold them as text) read on 10-12: 416 as they are, 3 typos set right,
    // 5 left out (2 blank, 3 typos nothing settles), each changed in place (column A), none added; 418, not 419: row 195
    // (a blank quantity) is held, its date read as a day waits with it. 13 quantities not numbers + the 5 dates: 18 rows held
    expect(await res.json()).toMatchObject({ ok: true, added: 2, changed: 418, gone: 0, revived: 0, missing: 0, badQty: 13, textDates: 424, textDatesConverted: 416, datesCorrected: 3, datesSkipped: 5, written: true });
    expect((h.db.runs[0].details as { corrected: { row: number }[]; skipped: { row: number }[] })).toMatchObject({
      corrected: [{ row: 717, used: "2025-12-23" }, { row: 719, used: "2025-12-23" }, { row: 720, used: "2025-12-23" }],
      skipped: [{ row: 529 }, { row: 545 }, { row: 721 }, { row: 722 }, { row: 723 }],
    });
    expect((h.db.runs[0].details as { held: { row: number }[] }).held.map((x) => x.row)).toEqual([195, 290, 293, 299, 529, 545, 721, 722, 723, 1936, 2682, 2683, 2687, 2688, 2909, 3503, 3786, 3801]);

    vi.useRealTimers();
    // inputsChanged(): the cache dropped and the new rows loaded at once (warmTracking), before any screen asks
    await vi.waitFor(() => expect(h.db.allRowsLoads).toBe(2), { timeout: 30_000 });

    const after = await reportFor(isoOf(rd));
    expect(after!.importedAt.getTime()).toBe(h.db.meta!.importedAt.getTime());
    expect(after!.inp.mtr).toHaveLength(inp.mtr.length + 2);
    expect(supplied(after)).toMatchObject({ supplied: was.supplied + 11, mtrLines: was.mtrLines + 2 }); // the text dates are all before the report day
    expect(h.db.allRowsLoads).toBe(2); // the screen took the inputs the write loaded
  }, 120_000);
});

describe("ADR 0086: the same sync through the API (Hermes)", () => {
  const post = (body: string) => V1.POST(new Request("https://atc.test/api/v1/mtr", { method: "POST", body }));
  beforeEach(() => { api.can = true; api.asked = []; });

  it("takes the rows an account sends as n8n's: same checks, the run logged as the API's with who sent them", async () => {
    const r = await post(bodyOf([...TEN, mtr(46361, 7)]));
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true, source: "api", by: "Hermes", result: "ok", added: 1 });
    expect(stored()).toEqual([...TEN, mtr(46361, 7)]);
    expect(api.asked).toEqual(["mtr.sync"]);
    expect(h.db.runs.map((x) => [x.source, x.by, x.result])).toEqual([["api", "Hermes", "ok"]]);
    expect(h.db.meta?.importedBy).toMatch(/^mtr sync \d{4}-\d{2}-\d{2} \d{2}:\d{2} by Hermes$/);
    // the same rows again: unchanged; an older read than the last one taken: refused, logged
    expect(await (await post(bodyOf([...TEN, mtr(46361, 7)]))).json()).toMatchObject({ ok: true, result: "unchanged" });
    const stale = await post(bodyOf(TEN, new Date(0).toISOString()));
    expect(stale.status).toBe(409);
    expect(stored()).toEqual([...TEN, mtr(46361, 7)]);
    expect(h.db.runs.map((x) => x.result)).toEqual(["ok", "unchanged", "rejected:stale"]);
    // a row it corrects is kept in Change history under the account, not "MTR sync"
    await post(bodyOf([...TEN.slice(1), mtr(46350, 9), mtr(46361, 7)]));
    expect(h.db.audit.at(-1)).toMatchObject({ actorId: 7, actorName: "Hermes" });
  });

  it("is refused without mtr.sync: nothing read, written or logged", async () => {
    api.can = false;
    const was = snap();
    const r = await post(bodyOf([...TEN, mtr(46361, 7)]));
    expect(r.status).toBe(403);
    expect(snap()).toBe(was);
    expect((await V1.GET(new Request("https://atc.test/api/v1/mtr"))).status).toBe(403);
  });

  it("gives the last runs to an account with the right", async () => {
    await post(bodyOf(TEN));
    const r = await V1.GET(new Request("https://atc.test/api/v1/mtr"));
    expect(r.status).toBe(200);
    expect((await r.json()).runs.map((x: { source: string; by: string }) => [x.source, x.by])).toEqual([["api", "Hermes"]]);
  });
});
