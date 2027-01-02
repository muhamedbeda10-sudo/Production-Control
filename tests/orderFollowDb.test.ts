import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import "@/tests/in2026";

// The orders followed over a period (#1362) on a real PostgreSQL: the figures are the pages' own, also right after new
// papers, when the stored days are not built yet. Runs only with TRACKING_TEST_DATABASE_URL (docs/testing.md).
const URL = process.env.TRACKING_TEST_DATABASE_URL;
vi.mock("server-only", () => ({}));

describe.skipIf(!URL)("what moved on the orders, beside the pages", () => {
  let db: typeof import("@/lib/db").prisma;
  let days: string[];
  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    const T = await import("@/lib/server/tracking"), { isoOf } = await import("@/lib/domain/dates"), { ENG } = await import("@/lib/tracking/engine");
    db = (await import("@/lib/db")).prisma;
    await db.$executeRawUnsafe(`TRUNCATE "TrackRow", "TrackRecording", "TrackMeta", "ImportFile", "AuditLog", "FactDay", "FactStage", "FactPart", "FactPaper", "FactShift", "FactShiftStage", "FactDept", "FactMachine", "FactRecord", "FactAttendance" RESTART IDENTITY CASCADE`);
    const inp = (await import("@/lib/tracking/numberLock")).readInputsFile("tests/fixtures/tracking/inputs-2026-12-09.json.gz");
    await T.saveInputs(inp, "file", "test", { replaceMtr: true, mtrReadAt: null });
    days = ENG.logDays(inp).slice(0, 3).map(isoOf).sort();
  }, 120_000);
  afterAll(async () => { await db?.$disconnect(); });

  it("the orders worked on, finished, stopped, late and to be late are the pages'", async () => {
    const { followedOrders } = await import("@/lib/server/orderFollow"), { finishedOrders, workingOn } = await import("@/lib/server/ordersNow"), { ordersToCall } = await import("@/lib/server/ordersToCall");
    const { lateList } = await import("@/lib/server/ordersByStation"), { engineStuckWork } = await import("@/lib/server/tracking"), { followCounts } = await import("@/lib/tracking/orderFollow"), { PRODUCT_LINES } = await import("@/lib/domain/lines");
    const [from, , to] = days, pieces = new Map<string, number>();
    expect(await db.factDay.count()).toBe(0); // nothing is stored yet
    const { rows } = (await followedOrders(from, to, PRODUCT_LINES))!;
    for (const d of days) for (const r of (await workingOn(d, PRODUCT_LINES))!.rows) pieces.set(r.mo.toUpperCase(), (pieces.get(r.mo.toUpperCase()) ?? 0) + r.pieces);
    expect(new Map(rows.filter((r) => r.pieces > 0).map((r) => [r.mo.toUpperCase(), r.pieces]))).toEqual(pieces);
    const ended = (await finishedOrders(to, PRODUCT_LINES))!, call = (await ordersToCall(to, PRODUCT_LINES))!, late = (await lateList(to))!;
    expect(new Set(rows.map((r) => r.mo)).size).toBe(rows.length);
    expect(followCounts(rows)).toEqual({
      worked: pieces.size, finished: new Set(ended.rows.filter((r) => r.madeOn && r.madeOn !== ended.first && r.madeOn >= from && r.madeOn <= to).map((r) => r.mo)).size,
      stopped: Object.values((await engineStuckWork())!.byLine).flat().length, late: new Set(late.map((r) => r.mo)).size, willBeLate: new Set(call.feed.rows.filter((r) => r.group === "soon").map((r) => r.mo)).size,
    });
    expect(await followedOrders("2099-01-01", "2099-01-01", PRODUCT_LINES)).toBeNull(); // no papers is not no work
    for (const r of rows) if (r.pieces > 0) expect(r.lastPaper, r.mo).not.toBeNull();
  }, 240_000);
});
