import { readFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The hourly MTR sync (POST /api/tracking/mtr-sync): n8n's token, the two ways the rows come in (the app reads the MTR
// sheet itself, or n8n sends them), the write by key (only the 'mtr' rows taken from a sheet: inserted, updated in place,
// never deleted), every run logged (GET: the last 20), and the report recomputed at once after a write.

type Row = { id: number; tab: string; rowNo: number; cells: unknown; origin: string };
type Meta = { id: number; rd: number | null; shift: string; mtrError: boolean; source: string; rows: number; importedAt: Date; importedBy: string | null; mtrReadAt?: Date | null };
type Run = Record<string, unknown> & { id: number; at: Date };
type Where = Record<string, unknown>;

const h = vi.hoisted(() => ({
  db: { rows: [] as Row[], meta: null as Meta | null, runs: [] as Run[], nextId: 1, logFails: false, allRowsLoads: 0, sql: [] as string[], locks: new Set<unknown>() },
  sheet: { raw: [] as unknown[][], shown: [] as unknown[][], fail: 0, gate: null as Promise<void> | null, reads: 0, throws: null as Error | null, realToken: false },
}));

/** Prisma's `where` as this code uses it: equal, { not }, { lt }, OR. */
const matches = (r: Row, where: Where = {}): boolean => Object.entries(where).every(([k, v]) => {
  if (k === "OR") return (v as Where[]).some((w) => matches(r, w));
  const x = (r as unknown as Record<string, unknown>)[k];
  if (v && typeof v === "object" && "not" in v) return x !== (v as { not: unknown }).not;
  if (v && typeof v === "object" && "lt" in v) return (x as number) < (v as { lt: number }).lt;
  return x === v;
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => {
  const { db } = h;
  const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
  const pick = (r: Row, select?: Record<string, boolean>) => (select ? Object.fromEntries(Object.keys(select).map((k) => [k, clone((r as unknown as Record<string, unknown>)[k])])) : clone(r));
  const trackRow = {
    findMany: async ({ where, select }: { where?: Where; select?: Record<string, boolean> }) => {
      if (!where) db.allRowsLoads++; // the inputs loaded whole (lib/server/tracking.ts loadInputs)
      return db.rows.filter((r) => matches(r, where)).sort((a, b) => a.rowNo - b.rowNo).map((r) => pick(r, select));
    },
    update: async ({ where, data }: { where: { tab_rowNo: { tab: string; rowNo: number } }; data: { cells: unknown } }) => {
      const r = db.rows.find((x) => x.tab === where.tab_rowNo.tab && x.rowNo === where.tab_rowNo.rowNo);
      if (!r) throw new Error("no such row");
      r.cells = clone(data.cells);
      return r;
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
    trackRow, trackMeta,
  });
  const meta = (m: Meta | null) => m && { ...m, importedAt: new Date(m.importedAt), mtrReadAt: m.mtrReadAt ? new Date(m.mtrReadAt) : m.mtrReadAt };
  return {
    prisma: {
      trackRow, trackMeta, mtrSyncRun,
      // all or nothing, as a database transaction
      $transaction: async (f: (t: ReturnType<typeof txOf>) => Promise<unknown>) => {
        const before = clone({ rows: db.rows, meta: db.meta }), held = new Set<unknown>();
        try {
          return await f(txOf(held));
        } catch (e) {
          db.rows = before.rows;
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

import { reportFor, saveInputs, saveMtrRows } from "@/lib/server/tracking";
import { mtrFromBody } from "@/lib/tracking/mtrSync";
import { toRows } from "@/lib/tracking/inputs";
import { dashView, type DashRaw } from "@/lib/tracking/dashboard";
import { isoOf } from "@/lib/tracking/views";
import type { TrackInputs } from "@/lib/tracking/engine";
import { GET, POST } from "@/app/api/tracking/mtr-sync/route";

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

describe("saving the MTR rows by key", () => {
  const today = [...TEN, mtr(46365, 14), mtr(46365, 8, 46366)];
  const at = new Date("2026-12-10T05:00:00Z");

  it("inserts the new keys after the stored rows, moves TrackMeta and leaves the rest as it was", async () => {
    const others = h.db.rows.filter((r) => r.tab !== "mtr").map((r) => ({ ...r }));
    const r = await saveMtrRows(mtrFromBody({ rows: [HEAD, ...today] }), at);
    expect(r).toMatchObject({ read: 12, stored: 10, added: 2, changed: 0, missing: 0, textDates: 0, written: true });
    expect(mtrRows().map((x) => [x.rowNo, x.id])).toEqual([...TEN.map((_, i) => [i, i + 1]), [10, 14], [11, 15]]); // the stored rows untouched
    expect(stored()).toEqual(today);
    expect(h.db.rows.filter((x) => x.tab !== "mtr")).toEqual(others);
    expect(h.db.meta).toEqual({ id: 1, rd: 46364, shift: "Shift: Day + Night", mtrError: false, source: "file", rows: 15, importedAt: at, importedBy: "mtr sync 2026-12-10 07:00", mtrReadAt: at });
  });

  it("writes nothing at all when the sheet has not changed", async () => {
    await saveMtrRows(mtrFromBody({ rows: [HEAD, ...today] }), at);
    const db = snap();
    const r = await saveMtrRows(mtrFromBody({ rows: [HEAD, ...today] }), new Date("2026-12-10T06:00:00Z"));
    expect(r).toMatchObject({ read: 12, stored: 12, added: 0, changed: 0, missing: 0, written: false });
    expect(snap()).toBe(db);
  });

  it("updates a corrected row in place, and keeps a row gone from the sheet (missing, never deleted)", async () => {
    const next = [mtr(46350, 99), ...TEN.slice(1, 9), mtr(46365, 3)]; // row 0's qty corrected, row 9 gone, one new
    const r = await saveMtrRows(mtrFromBody({ rows: [HEAD, ...next] }), at);
    expect(r).toMatchObject({ read: 10, stored: 10, added: 1, changed: 1, missing: 1, written: true });
    expect(r.details).toEqual({
      added: ["SF01/INT/46365 | S01408-1 | 12006E18M15 | Tank | FB-022 #1"],
      changed: [{ rowNo: 0, key: "SF01/INT/46350 | S01408-1 | 12006E18M15 | Tank | FB-022 #1", cols: ["H"] }],
      missing: [{ rowNo: 9, key: "SF01/INT/46359 | S01408-1 | 12006E18M15 | Tank | FB-022 #1" }],
      corrected: [],
      skipped: [],
    });
    expect(stored()).toEqual([mtr(46350, 99), ...TEN.slice(1), mtr(46365, 3)]);
    expect(h.db.meta!.rows).toBe(14);
  });

  it("never doubles a row, run after run, nor folds true duplicates", async () => {
    const dup = [...TEN, mtr(46365), mtr(46365)];
    for (let i = 0; i < 3; i++) await saveMtrRows(mtrFromBody({ rows: [HEAD, ...dup] }), at);
    expect(stored()).toEqual(dup);
  });

  it("takes both lines' rows: none is left out", async () => {
    const both = [...today, mtr(46365, 3, 46367, "S01500-LV")];
    expect((await saveMtrRows(mtrFromBody({ rows: [HEAD, ...both] }), at)).read).toBe(13);
    expect(stored()).toEqual(both);
  });

  it("stores a text date as its day, sets a typo right from its MTR#, and keeps an unsettled one as text (left out)", async () => {
    const text = (d: string, n: number, qty = 2) => [d, ...mtr(1, qty, n).slice(1)];
    const sheet = [...today, text("10-12-2026", 77), text("10-12-2062", 46365, 1), text("10-12-2031", 78)];
    const r = await saveMtrRows(mtrFromBody({ rows: [HEAD, ...sheet] }), at);
    expect(r).toMatchObject({ added: 5, textDates: 3, textDatesConverted: 1, datesCorrected: 1, datesSkipped: 1 });
    expect(stored().slice(-3).map((c) => (c as unknown[])[0])).toEqual([46366, 46365, "10-12-2031"]);
    expect(r.details.corrected).toEqual([{ row: 16, mtr: "SF01/INT/46365", text: "10-12-2062", used: "2026-12-09", why: "2062-12-10 is after 2026-12-17; the other lines of SF01/INT/46365 are dated 2026-12-09" }]);
    expect(r.details.skipped).toEqual([{ row: 17, mtr: "SF01/INT/78", text: "10-12-2031", used: null, why: expect.stringMatching(/^2031-12-10 is after 2026-12-17; no other line of its MTR# is dated/) }]);
    // the same sheet an hour later: the same rows, nothing written
    expect(await saveMtrRows(mtrFromBody({ rows: [HEAD, ...sheet] }), new Date("2026-12-10T06:00:00Z"))).toMatchObject({ written: false, changed: 0, added: 0, datesCorrected: 1, datesSkipped: 1 });
  });

  it("reads a stored text date as its day in place: the row's key kept, column A changed, nothing added", async () => {
    h.db.rows.find((x) => x.tab === "mtr" && x.rowNo === 3)!.cells = ["01-12-2026", ...TEN[3].slice(1)];
    const r = await saveMtrRows(mtrFromBody({ rows: [HEAD, ["01-12-2026", ...TEN[3].slice(1)], ...TEN.slice(0, 3), ...TEN.slice(4)] }), at);
    expect(r).toMatchObject({ added: 0, changed: 1, missing: 0, textDatesConverted: 1 });
    expect(r.details.changed).toEqual([{ rowNo: 3, key: "SF01/INT/46353 | S01408-1 | 12006E18M15 | Tank | FB-022 #1", cols: ["A"] }]);
    expect(mtrRows()[3]).toMatchObject({ id: 4, cells: [46357, ...TEN[3].slice(1)] });
  });

  it("writes nothing when a guard refuses", async () => {
    const db = snap();
    await expect(saveMtrRows(mtrFromBody({ rows: [HEAD, ...TEN.slice(0, 9)] }), at)).rejects.toMatchObject({ status: 422, reason: "below-98pct", counts: { read: 9, stored: 10, missing: 1 } });
    await expect(saveMtrRows(mtrFromBody({ rows: [HEAD.slice(1), ...today] }), at)).rejects.toMatchObject({ status: 422, reason: "header" });
    await expect(saveMtrRows(mtrFromBody({ rows: [HEAD] }), at)).rejects.toMatchObject({ status: 422, reason: "empty" });
    expect(snap()).toBe(db);
  });

  it("puts new rows after an app MTR row among the sheet's numbers, and refuses with no inputs yet", async () => {
    h.db.rows.push({ id: 99, tab: "mtr", rowNo: 10, cells: mtr(46365), origin: "app" });
    await saveMtrRows(mtrFromBody({ rows: [HEAD, ...today] }), at);
    expect(mtrRows().map((r) => r.rowNo)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12]);
    h.db.meta = null;
    await expect(saveMtrRows(mtrFromBody({ rows: [HEAD, ...today] }), at)).rejects.toMatchObject({ status: 409, reason: "no-inputs" });
  });

  // Codex's review 10-12, HIGH 1: two rows of one key (10 and 20), the sheet drops the 10 and corrects the 20 to 25
  it("updates the corrected row of a key, not the first one, and keeps the dropped one: 35 stored, not 45", async () => {
    const pair = [mtr(46364, 10, 1), mtr(46365, 20, 1)], others = Array.from({ length: 98 }, (_, i) => mtr(46000 + i, 1, 500 + i));
    h.db.rows = h.db.rows.filter((r) => r.tab !== "mtr");
    [...others.slice(0, 40), ...pair, ...others.slice(40)].forEach((cells, i) => h.db.rows.push({ id: h.db.nextId++, tab: "mtr", rowNo: i, cells, origin: "sheet" }));
    const r = await saveMtrRows(mtrFromBody({ rows: [HEAD, ...others.slice(0, 40), mtr(46365, 25, 1), ...others.slice(40)] }), at);
    expect(r).toMatchObject({ read: 99, stored: 100, added: 0, changed: 1, missing: 1, written: true });
    expect(mtrRows().filter((x) => (x.cells as unknown[])[6] === "SF01/INT/1").map((x) => [x.rowNo, (x.cells as unknown[])[7]])).toEqual([[40, 10], [41, 25]]);
  });

  // Codex's review 10-12, MEDIUM 5: a number in column A was taken as a day, whatever it was
  it("never takes a number out of range as a stored row's date: set right or left out, and listed either way", async () => {
    const sheet = TEN.map((r, i) => (i === 3 ? [20261210, ...r.slice(1)] : r));
    const r = await saveMtrRows(mtrFromBody({ rows: [HEAD, ...sheet] }), at);
    expect(r).toMatchObject({ changed: 1, datesSkipped: 1, textDates: 0 });
    expect(r.details.skipped).toEqual([{ row: 6, mtr: "SF01/INT/46353", text: "20261210", used: null, why: expect.stringMatching(/^20261210 is after 2026-12-17; no other line of its MTR# is dated/) }]);
    expect(mtrRows()[3].cells).toEqual(["20261210", ...TEN[3].slice(1)]); // no day: the engine leaves it out, as a text date
  });

  // Codex's review 10-12, HIGH 2: rows read before a run that wrote never overwrite its rows
  it("refuses rows read before the last run that wrote (409 stale), writing nothing; the same read again is taken", async () => {
    await saveMtrRows(mtrFromBody({ rows: [HEAD, ...today] }), at);
    const db = snap(), late = new Date("2026-12-10T05:10:00Z");
    await expect(saveMtrRows(mtrFromBody({ rows: [HEAD, ...TEN, mtr(46366, 1)] }), late, new Date("2026-12-10T04:59:59Z"))).rejects.toMatchObject({ status: 409, reason: "stale" });
    expect(snap()).toBe(db);
    expect(await saveMtrRows(mtrFromBody({ rows: [HEAD, ...today] }), late, at)).toMatchObject({ written: false });
    expect(await saveMtrRows(mtrFromBody({ rows: [HEAD, ...today, mtr(46366, 1)] }), late)).toMatchObject({ written: true, added: 1 });
    expect(h.db.meta!.mtrReadAt).toEqual(late);
  });
});

// Codex's review 10-12, MEDIUM 3: the inputs replaced whole took no lock against a paper's Confirm or the MTR sync
describe("replacing the inputs whole (saveInputs)", () => {
  it("takes the inputs' lock first, as every other write of them", async () => {
    const inp = { rd: 46364, shift: "Shift: Day", mtrError: false, plans: {}, mtr: TEN, log: [[46364, "Day", "Cutting"]] } as unknown as TrackInputs;
    expect(await saveInputs(inp, "file", "a test")).toEqual({ rows: 11, appRows: 1 });
    expect(h.db.sql).toEqual(["SELECT pg_advisory_xact_lock(?) [7381001]"]);
  });
});

describe("the route", () => {
  const post = (opts: { auth?: string; body?: string } = {}) =>
    POST(new Request("https://x/api/tracking/mtr-sync", { method: "POST", headers: opts.auth ? { authorization: opts.auth } : {}, body: opts.body }));
  const get = (auth?: string) => GET(new Request("https://x/api/tracking/mtr-sync", { headers: auth ? { authorization: auth } : {} }));
  const ok = `Bearer ${TOKEN}`;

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
    const res = await post({ auth: ok, body: JSON.stringify({ rows: [HEAD, ...TEN, mtr(46365)] }) });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, source: "body", result: "ok", read: 11, stored: 10, added: 1, changed: 0, missing: 0, textDates: 0, textDatesConverted: 0, datesCorrected: 0, datesSkipped: 0, written: true, tookMs: expect.any(Number) });
    expect(h.db.runs).toEqual([expect.objectContaining({ source: "body", result: "ok", read: 11, stored: 10, added: 1, changed: 0, missing: 0, textDates: 0, textDatesConverted: 0, datesCorrected: 0, datesSkipped: 0, message: null, details: { added: ["SF01/INT/46365 | S01408-1 | 12006E18M15 | Tank | FB-022 #1"], changed: [], missing: [], corrected: [], skipped: [] } })]);
  });

  it("logs the text dates read, corrected and left out, each with its sheet row", async () => {
    const res = await post({ auth: ok, body: JSON.stringify({ rows: [HEAD, ...TEN, ["01-12-2026", ...mtr(1, 1, 46351).slice(1)], ["01-12-2039", ...mtr(1, 1, 7).slice(1)], ["", ...mtr(1, 1, 8).slice(1)], ...TEN.map((r) => mtr(r[0] as number, 1, 70 + (r[0] as number)))] }) }); // 2 undated of 23: under 10%
    expect(res.status).toBe(200);
    expect(h.db.runs[0]).toMatchObject({ textDates: 3, textDatesConverted: 1, datesCorrected: 0, datesSkipped: 2 });
    expect((h.db.runs[0].details as { skipped: unknown[] }).skipped).toEqual([
      { row: 14, mtr: "SF01/INT/7", text: "01-12-2039", used: null, why: expect.stringMatching(/^2039-12-01 is after/) },
      { row: 15, mtr: "SF01/INT/8", text: "", used: null, why: "no date" },
    ]);
  });

  it("reads the MTR sheet itself with no body, dates as the sheet shows them; the same sheet again is 'unchanged'", async () => {
    h.sheet.raw = [HEAD, ...TEN.map((r) => [(r[0] as number) + 0.25, ...r.slice(1)])];
    h.sheet.shown = h.sheet.raw.map((r, i) => (i ? [`${i}-12-2026 06:00`, ...r.slice(1).map(String)] : r));
    expect(await (await post({ auth: ok })).json()).toMatchObject({ ok: true, source: "sheet", result: "ok", read: 10, added: 0, changed: 0, written: true }); // mtrError cleared
    const loads = h.db.allRowsLoads;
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
    let res = await post({ auth: ok, body: JSON.stringify({ rows: [HEAD, mtr(46365)] }) });
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ ok: false, result: "rejected:below-98pct", read: 1, stored: 10, missing: 10, error: expect.stringMatching(/fewer than 98%/) });
    res = await post({ auth: ok, body: JSON.stringify({ rows: [["Date", "Month"], ...TEN] }) });
    expect(res.status).toBe(422);
    res = await post({ auth: ok, body: "not json" });
    expect(res.status).toBe(400);
    res = await post({ auth: ok, body: JSON.stringify({ row: [] }) });
    expect(res.status).toBe(400);
    expect(stored()).toEqual(TEN);
    expect(h.db.runs.map((r) => r.result)).toEqual(["rejected:below-98pct", "rejected:header", "rejected:bad-body", "rejected:bad-body"]);
    expect(h.db.runs[0]).toMatchObject({ read: 1, stored: 10, added: null, changed: null, missing: 10, textDates: 0, message: expect.stringMatching(/10 of the stored rows are missing/) });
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
    const second = await post({ auth: ok, body: JSON.stringify({ rows: [HEAD, ...TEN, mtr(46366)] }) });
    expect(second.status).toBe(409);
    expect(await second.json()).toMatchObject({ ok: false, result: "rejected:busy" });
    open();
    expect(await (await first).json()).toMatchObject({ ok: true, source: "sheet", added: 1 });
    expect(stored()).toEqual([...TEN, mtr(46365)]);
    expect(await (await post({ auth: ok })).json()).toMatchObject({ ok: true, result: "unchanged" }); // the lock let go
  });

  it("takes n8n's readAt: rows read before the last run that wrote are refused (409 stale); a bad or future one is a bad body", async () => {
    await post({ auth: ok, body: JSON.stringify({ rows: [HEAD, ...TEN, mtr(46365)] }) });
    const send = (readAt: unknown) => post({ auth: ok, body: JSON.stringify({ readAt, rows: [HEAD, ...TEN, mtr(46365), mtr(46366)] }) });
    let res = await send(new Date(Date.now() - 3_600_000).toISOString());
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ result: "rejected:stale", error: expect.stringMatching(/read at .* before the last run that wrote/) });
    expect((await send("yesterday")).status).toBe(400);
    expect((await send(new Date(Date.now() + 3_600_000).toISOString())).status).toBe(400);
    expect(stored()).toEqual([...TEN, mtr(46365)]);
    res = await send(new Date().toISOString());
    expect(await res.json()).toMatchObject({ ok: true, added: 1 });
    expect(h.db.runs.map((r) => r.result)).toEqual(["ok", "rejected:stale", "rejected:bad-body", "rejected:bad-body", "ok"]);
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
    const res = await post({ auth: ok, body: JSON.stringify({ rows: [HEAD, ...TEN, mtr(46365)] }) });
    expect(res.status).toBe(200);
    expect(stored()).toHaveLength(11);
    expect(console.error).toHaveBeenCalledWith("mtr sync: the run could not be logged", expect.any(Error));
  });

  it("gives the last 20 runs, newest first", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      for (let i = 0; i < 22; i++) {
        vi.setSystemTime(new Date(Date.UTC(2026, 11, 10, i)));
        await post({ auth: ok, body: JSON.stringify({ rows: [HEAD, ...TEN] }) });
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
    const inp = JSON.parse(gunzipSync(readFileSync(path.join(process.cwd(), "data/tracking/sheet-final-2026-12-09.json.gz"))).toString("utf8")) as TrackInputs;
    const { meta, rows } = toRows(inp);
    h.db.rows = rows.map((r, i) => ({ id: i + 1, tab: r.tab, rowNo: r.rowNo, cells: r.cells, origin: "sheet" }));
    h.db.nextId = rows.length + 1;
    h.db.meta = { id: 1, rd: meta.rd === "" ? null : meta.rd, shift: meta.shift, mtrError: meta.mtrError, source: "file", rows: rows.length, importedAt: T0, importedBy: "the sheet's last state (09-12)" };
    vi.stubEnv("NEXT_RUNTIME", "nodejs"); // as in the server: a write warms the cache at once

    const before = await reportFor();
    expect(before).not.toBeNull();
    const rd = before!.rd!;
    const supplied = (rep: typeof before) => dashView(rep!.out.dash.raw as DashRaw, null).day;
    const was = supplied(before);
    expect(h.db.allRowsLoads).toBe(1);

    // the MTR sheet: the same rows, and two new MTR lines supplied on the report day (7 + 4 pieces)
    const sheet = inp.mtr.filter((r) => r.some((c) => c !== ""));
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-10T05:00:00Z")); // 'today' for the text dates: row 717 (23-12-2026) is a typo until 16-12
    const res = await POST(new Request("https://x/api/tracking/mtr-sync", { method: "POST", headers: { authorization: `Bearer ${TOKEN}` }, body: JSON.stringify({ rows: [HEAD, ...sheet, mtr(rd, 7, 90001), mtr(rd, 4, 90002)] }) }));
    // the sheet's 424 text dates (the inputs of 09-12 hold them as text) read on 10-12: 416 as they are, 3 typos set right,
    // 5 left out (2 blank, 3 typos nothing settles), each changed in place (column A), none added
    expect(await res.json()).toMatchObject({ ok: true, added: 2, changed: 419, missing: 0, textDates: 424, textDatesConverted: 416, datesCorrected: 3, datesSkipped: 5, written: true });
    expect((h.db.runs[0].details as { corrected: { row: number }[]; skipped: { row: number }[] })).toMatchObject({
      corrected: [{ row: 717, used: "2025-12-23" }, { row: 719, used: "2025-12-23" }, { row: 720, used: "2025-12-23" }],
      skipped: [{ row: 529 }, { row: 545 }, { row: 721 }, { row: 722 }, { row: 723 }],
    });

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
