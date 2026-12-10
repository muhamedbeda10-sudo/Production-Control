import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The daily MTR sync (POST /api/tracking/mtr-sync): n8n's secret, the two ways the rows come in (the app reads the MTR
// sheet itself, or n8n sends them), and the write: only the 'mtr' rows taken from a sheet are replaced, in one
// transaction, a second run changes nothing, and a refused run writes nothing.

type Row = { id: number; tab: string; rowNo: number; cells: unknown; origin: string };
type Meta = { id: number; rd: number | null; shift: string; mtrError: boolean; source: string; rows: number; importedAt: Date; importedBy: string | null };
type Where = Record<string, unknown>;

const h = vi.hoisted(() => ({ db: { rows: [] as Row[], meta: null as Meta | null, nextId: 1 }, sheet: { raw: [] as unknown[][], shown: [] as unknown[][], fail: 0 } }));

/** Prisma's `where` as this test uses it: equal, { not }, { lt }. */
const matches = (r: Row, where: Where = {}) => Object.entries(where).every(([k, v]) => {
  const x = (r as unknown as Record<string, unknown>)[k];
  if (v && typeof v === "object" && "not" in v) return x !== (v as { not: unknown }).not;
  if (v && typeof v === "object" && "lt" in v) return (x as number) < (v as { lt: number }).lt;
  return x === v;
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => {
  const { db } = h;
  const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
  const tx = {
    $executeRaw: async () => 0,
    trackRow: {
      findMany: async ({ where }: { where: Where }) => db.rows.filter((r) => matches(r, where)).sort((a, b) => a.rowNo - b.rowNo).map((r) => ({ rowNo: r.rowNo, cells: clone(r.cells) })),
      count: async ({ where }: { where: Where }) => db.rows.filter((r) => matches(r, where)).length,
      deleteMany: async ({ where }: { where: Where }) => { const n = db.rows.length; db.rows = db.rows.filter((r) => !matches(r, where)); return { count: n - db.rows.length }; },
      createMany: async ({ data }: { data: (Omit<Row, "id" | "origin"> & { origin?: string })[] }) => {
        for (const d of data) {
          if (db.rows.some((r) => r.tab === d.tab && r.rowNo === d.rowNo)) throw new Error(`unique (tab, rowNo): ${d.tab} ${d.rowNo}`);
          db.rows.push({ id: db.nextId++, ...clone(d), origin: d.origin ?? "sheet" });
        }
        return { count: data.length };
      },
    },
    trackMeta: {
      findUnique: async () => (db.meta ? { ...db.meta } : null),
      update: async ({ data }: { data: Partial<Meta> & { rows?: { increment: number } } }) => {
        const { rows, ...rest } = data;
        db.meta = { ...db.meta!, ...rest, ...(rows ? { rows: db.meta!.rows + rows.increment } : {}) };
        return db.meta;
      },
    },
  };
  return {
    prisma: {
      // all or nothing, as a database transaction
      $transaction: async (f: (t: typeof tx) => Promise<unknown>) => {
        const before = clone({ rows: db.rows, meta: db.meta });
        try {
          return await f(tx);
        } catch (e) {
          db.rows = before.rows;
          db.meta = before.meta && { ...before.meta, importedAt: new Date(before.meta.importedAt) };
          throw e;
        }
      },
    },
  };
});
vi.mock("@/lib/server/googleSheets", async (orig) => ({
  ...(await orig<typeof import("@/lib/server/googleSheets")>()),
  accessToken: async () => "token",
  serviceAccountEmail: () => "atc-app@atc.iam.gserviceaccount.com",
  batchValues: async (_id: string, _t: string, _r: string[], render: string) => {
    const { SheetReadError } = await import("@/lib/server/googleSheets");
    if (h.sheet.fail) throw new SheetReadError(`Reading the MTR sheet failed (${h.sheet.fail})`, h.sheet.fail);
    return [render === "UNFORMATTED_VALUE" ? h.sheet.raw : h.sheet.shown];
  },
}));

import { saveMtrRows } from "@/lib/server/tracking";
import { mtrFromBody } from "@/lib/tracking/mtrSync";
import { POST } from "@/app/api/tracking/mtr-sync/route";

const TOKEN = "m".repeat(40);
const HEAD = ["Date", "Month ", "SOI#", "MSN#", "Product Name", "Product CODE", "MTR#", "MTR QTY", "MTR Status", "MO Number", " MO Status", "PP File Status"];
const mtr = (day: number, qty = 5, soi = "S01408-1") => [day, "December Plan 2026", soi, "12006E18M15", "Tank", "FB-022", "SF01/INT/01690", qty, "Ready", ""];
const T0 = new Date("2026-12-09T19:28:23Z");
const stored = () => h.db.rows.filter((r) => r.tab === "mtr" && r.origin === "sheet").sort((a, b) => a.rowNo - b.rowNo).map((r) => r.cells);

beforeEach(() => {
  vi.stubEnv("MTR_SYNC_TOKEN", TOKEN);
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  h.sheet.fail = 0;
  h.db.nextId = 1;
  const add = (tab: string, rowNo: number, cells: unknown, origin = "sheet") => h.db.rows.push({ id: h.db.nextId++, tab, rowNo, cells, origin });
  h.db.rows = [];
  for (let i = 0; i < 10; i++) add("mtr", i, mtr(46350 + i));
  add("log", 0, [46364, "Day", "Cutting"]);
  add("log", 1_000_000, [46365, "Day", "Cutting"], "app");
  add("plan:TX", 85, ["MO-NEW"], "app");
  h.db.meta = { id: 1, rd: 46364, shift: "Shift: Day + Night", mtrError: true, source: "file", rows: 13, importedAt: T0, importedBy: "the sheet's last state (09-12)" };
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("saving the MTR rows", () => {
  const today = [...Array.from({ length: 10 }, (_, i) => mtr(46350 + i)), mtr(46365, 14), mtr(46365, 8)];
  const at = new Date("2026-12-10T05:00:00Z");

  it("replaces only the sheet's 'mtr' rows, moves TrackMeta and leaves the rest as it was", async () => {
    const others = h.db.rows.filter((r) => r.tab !== "mtr").map((r) => ({ ...r }));
    const r = await saveMtrRows(mtrFromBody({ rows: [HEAD, ...today] }), at);
    expect(r).toEqual({ read: 12, stored: 10, added: 2, changed: 0, removed: 0, written: true });
    expect(stored()).toEqual(today);
    expect(h.db.rows.filter((x) => x.tab !== "mtr")).toEqual(others);
    expect(h.db.meta).toEqual({ id: 1, rd: 46364, shift: "Shift: Day + Night", mtrError: false, source: "file", rows: 15, importedAt: at, importedBy: "mtr sync 2026-12-10 07:00" });
  });

  it("changes nothing the second time", async () => {
    await saveMtrRows(mtrFromBody({ rows: [HEAD, ...today] }), at);
    const db = JSON.stringify(h.db);
    const r = await saveMtrRows(mtrFromBody({ rows: [HEAD, ...today] }), new Date("2026-12-10T06:00:00Z"));
    expect(r).toEqual({ read: 12, stored: 12, added: 0, changed: 0, removed: 0, written: false });
    expect(JSON.stringify(h.db)).toBe(db);
  });

  it("counts a row changed in place and the rows gone from the end", async () => {
    const next = [mtr(46350, 99), ...Array.from({ length: 8 }, (_, i) => mtr(46351 + i))];
    expect(await saveMtrRows(mtrFromBody({ rows: [HEAD, ...next] }), at)).toMatchObject({ read: 9, stored: 10, added: 0, changed: 1, removed: 1, written: true });
    expect(stored()).toEqual(next);
    expect(h.db.meta!.rows).toBe(12);
  });

  it("takes both lines' rows: none is left out", async () => {
    const both = [...today, mtr(46365, 3, "S01500-LV")];
    expect((await saveMtrRows(mtrFromBody({ rows: [HEAD, ...both] }), at)).read).toBe(13);
    expect(stored()).toEqual(both);
  });

  it("writes nothing when a guard refuses", async () => {
    const db = JSON.stringify(h.db);
    await expect(saveMtrRows(mtrFromBody({ rows: [HEAD, ...today.slice(0, 7)] }), at)).rejects.toMatchObject({ status: 422, message: expect.stringMatching(/fewer than 80%/) });
    await expect(saveMtrRows(mtrFromBody({ rows: [HEAD.slice(1), ...today] }), at)).rejects.toMatchObject({ status: 422, message: expect.stringMatching(/Unexpected header/) });
    await expect(saveMtrRows(mtrFromBody({ rows: [HEAD] }), at)).rejects.toMatchObject({ status: 422, message: expect.stringMatching(/no rows/) });
    expect(JSON.stringify(h.db)).toBe(db);
  });

  it("refuses when there are no inputs yet, or an app row sits among the sheet's MTR rows", async () => {
    h.db.rows.push({ id: 99, tab: "mtr", rowNo: 10, cells: mtr(46365), origin: "app" });
    await expect(saveMtrRows(mtrFromBody({ rows: [HEAD, ...today] }), at)).rejects.toMatchObject({ status: 409 });
    h.db.meta = null;
    await expect(saveMtrRows(mtrFromBody({ rows: [HEAD, ...today] }), at)).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/no tracking inputs/) });
  });
});

describe("the route", () => {
  const post = (opts: { auth?: string; body?: string } = {}) =>
    POST(new Request("https://x/api/tracking/mtr-sync", { method: "POST", headers: opts.auth ? { authorization: opts.auth } : {}, body: opts.body }));
  const ok = `Bearer ${TOKEN}`;

  it("is closed while MTR_SYNC_TOKEN is not set, and to a caller without it", async () => {
    vi.stubEnv("MTR_SYNC_TOKEN", "");
    expect((await post({ auth: ok })).status).toBe(503);
    vi.stubEnv("MTR_SYNC_TOKEN", TOKEN);
    expect((await post()).status).toBe(401);
    expect((await post({ auth: `Bearer ${"x".repeat(40)}` })).status).toBe(401);
    expect((await post({ auth: TOKEN })).status).toBe(401);
    expect(stored()).toHaveLength(10);
  });

  it("takes the rows n8n sends", async () => {
    const res = await post({ auth: ok, body: JSON.stringify({ rows: [HEAD, ...Array.from({ length: 11 }, (_, i) => mtr(46350 + i))] }) });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, source: "body", read: 11, stored: 10, added: 1, changed: 0, removed: 0, tookMs: expect.any(Number) });
  });

  it("reads the MTR sheet itself with no body, dates as the sheet shows them", async () => {
    h.sheet.raw = [HEAD, ...Array.from({ length: 10 }, (_, i) => mtr(46350 + i + 0.25))];
    h.sheet.shown = h.sheet.raw.map((r, i) => (i ? [`${i}-12-2026 06:00`, ...r.slice(1).map(String)] : r));
    const res = await post({ auth: ok });
    expect(await res.json()).toMatchObject({ ok: true, source: "sheet", read: 10, added: 0, changed: 0, removed: 0, written: true }); // mtrError cleared
    expect((await (await post({ auth: ok, body: "{}" })).json()).written).toBe(false);
  });

  it("names the service account to share the sheet with when Google refuses it", async () => {
    h.sheet.fail = 403;
    const res = await post({ auth: ok });
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ ok: false, serviceAccount: "atc-app@atc.iam.gserviceaccount.com", error: expect.stringMatching(/share the sheet with atc-app@atc.iam.gserviceaccount.com/) });
  });

  it("answers a refusal or a bad body with its reason, writing nothing", async () => {
    let res = await post({ auth: ok, body: JSON.stringify({ rows: [HEAD, mtr(46365)] }) });
    expect(res.status).toBe(422);
    expect((await res.json()).error).toMatch(/fewer than 80%/);
    res = await post({ auth: ok, body: "not json" });
    expect(res.status).toBe(400);
    res = await post({ auth: ok, body: JSON.stringify({ row: [] }) });
    expect(res.status).toBe(400);
    expect(stored()).toHaveLength(10);
  });
});
