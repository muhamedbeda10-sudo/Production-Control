import { describe, it, expect, vi, beforeEach } from "vitest";
import { floorOnlyRefusal } from "@/lib/domain/constants";

// ---- mock harness for the worklist server actions ----------------------------
// The actions orchestrate Prisma + Next cache + auth guards around the (already
// unit-tested) domain helpers. We stub the I/O boundary and assert on the
// validation guards and the DB writes each action decides to make.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    prisma: {
      masterOrder: { findFirst: fn(), findUnique: fn(), findMany: fn() },
      planSchedule: { findFirst: fn(), groupBy: vi.fn(async () => []) },
      planOrder: { findFirst: fn() },
      returnEntry: { findUnique: fn() },
      handoverEntry: { findFirst: fn(), create: fn(), aggregate: fn(), groupBy: fn() },
      plan: { upsert: fn(), findUnique: fn(), findFirst: fn() },
      materialUsage: { findMany: fn() },
      worklistPush: { upsert: fn(), findUnique: fn() },
      $transaction: fn(),
    },
    revalidatePath: vi.fn(),
    checkOutputChain: vi.fn(),
    recheck: vi.fn(),
    lockOrder: vi.fn(),
    lockOrders: vi.fn(),
    orderHoldError: vi.fn(),
    requireDeptEdit: vi.fn(),
    requireAdmin: vi.fn(),
    requirePerm: vi.fn(),
    getPlanWindows: vi.fn(),
    getSettings: vi.fn(),
    getWeekPlansAsking: vi.fn(),
    takeBackRecorded: vi.fn(),
    // the day and shift a record lands on (lib/server/recordingSlot.ts) — stubbed, so no test depends on the hour it runs at
    slot: vi.fn(),
    datedSlot: vi.fn(),
    // the action's catch tells a refusal by its class (lib/server/errors UserError)
    ChainRefused: class extends Error {},
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("next/cache", () => ({ revalidatePath: h.revalidatePath }));
vi.mock("@vercel/blob", () => ({ put: vi.fn(), del: vi.fn() }));
vi.mock("@/lib/server/outputGuard", () => ({ checkOutputChain: h.checkOutputChain, recheckChainLocked: h.recheck, lockOrder: h.lockOrder, ChainRefused: h.ChainRefused, lockOrders: h.lockOrders, orderHoldError: h.orderHoldError, orderLockKey: (r: { mo?: string | null; bom: string }) => (r.mo ?? "").trim() || `bom:${r.bom}`, sameTotal: (a: number, b: number) => Math.abs(a - b) < 1e-6 }));
vi.mock("@/lib/server/data", () => ({ getPlanWindows: h.getPlanWindows, getSettings: h.getSettings }));
vi.mock("@/lib/server/auth", () => ({
  requireDeptEdit: h.requireDeptEdit,
  requireAdmin: h.requireAdmin,
  requirePerm: h.requirePerm,
}));
vi.mock("@/lib/server/weeklyPlanTracker", () => ({ getWeekPlansAsking: h.getWeekPlansAsking }));
vi.mock("@/lib/server/takeBack", () => ({ takeBackRecorded: h.takeBackRecorded }));
vi.mock("@/lib/server/recordingSlot", () => ({ getRecordingSlot: h.slot, getDatedSlot: h.datedSlot }));

import { addOutsidePlanWork, recordOutput, recordTrackerTotal, recordGroupOutput, redeliverReturn, returnToUpstream } from "@/app/worklist/actions";

function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

const OK_GUARD = { user: { name: "tester" } };
const DATE = "2026-07-22";
/** The factory day the stubbed clock reads, and the day before it. */
const TODAY = "2026-11-18";
const YESTERDAY = "2026-11-17";
const slotOf = (dayISO: string, shift: string) => ({ dayISO, shift, date: new Date(`${dayISO}T00:00:00.000Z`) });

beforeEach(() => {
  vi.clearAllMocks();
  // default: permitted, chain clear, empty plan windows
  h.requireDeptEdit.mockResolvedValue(OK_GUARD);
  h.requireAdmin.mockResolvedValue(OK_GUARD);
  h.requirePerm.mockResolvedValue(OK_GUARD);
  h.checkOutputChain.mockResolvedValue(null);
  h.orderHoldError.mockResolvedValue(null);
  h.getPlanWindows.mockResolvedValue([]);
  h.getSettings.mockResolvedValue({ leadCut: 4 });
  // after the morning cut-off: a record made now is today's day shift's
  h.slot.mockResolvedValue(slotOf(TODAY, "S9"));
  // a record that names its day keeps it, on the shift it says or the day shift
  h.datedSlot.mockImplementation(async (dayISO: string, shift: string) => slotOf(dayISO, shift || "S9"));
  h.prisma.plan.upsert.mockResolvedValue({});
  h.prisma.handoverEntry.create.mockResolvedValue({ id: 1 });
  h.prisma.handoverEntry.aggregate.mockResolvedValue({ _sum: { qty: 0 } });
  h.prisma.masterOrder.findMany.mockResolvedValue([]);
  h.prisma.masterOrder.findUnique.mockResolvedValue(null);
  h.prisma.handoverEntry.groupBy.mockResolvedValue([]);
  // the Material tab nests plenty of every part for any order asked about —
  // the gate's own cases below narrow it
  // (the gate asks for the orders' own lines OR their child MOs' — the first names the orders)
  h.prisma.materialUsage.findMany.mockImplementation(async ({ where }: { where: { OR: [{ mo: { in: string[] } }] } }) =>
    where.OR[0].mo.in.flatMap((mo) => ["FB-022", "FB-024", "FB-027", "FB-051", "FB-058"].map((partCode) => ({ mo, month: "November 2026", partCode, partName: "", units: 1000 })).concat([{ mo, month: "November 2026", partCode: "", partName: "MONO BOX", units: 1000 }])),
  );
  // run the transaction body against a tx whose create() we can inspect
  txWrites.length = 0;
  txLedger.aggregate = txLedger.groupBy = null;
  openReturns.clear();
  h.prisma.$transaction.mockImplementation((body: (tx: unknown) => Promise<unknown>) => {
    const p = body({
      handoverEntry: {
        create: async ({ data }: { data: Record<string, unknown> }) => { txWrites.push(data); return { id: 1 }; },
        // under the order's lock the totals are read again, through the transaction:
        // the same ledger the first read saw, unless a test moves it (txLedger)
        aggregate: (a: unknown) => (txLedger.aggregate ?? h.prisma.handoverEntry.aggregate)(a),
        groupBy: (a: unknown) => (txLedger.groupBy ?? h.prisma.handoverEntry.groupBy)(a),
        findFirst: (a: unknown) => h.prisma.handoverEntry.findFirst(a),
      },
      // a merged row's members are read again through the transaction
      masterOrder: { findMany: (a: unknown) => h.prisma.masterOrder.findMany(a) },
      planSchedule: { groupBy: () => h.prisma.planSchedule.groupBy(), findFirst: (a: unknown) => h.prisma.planSchedule.findFirst(a) },
      planOrder: { findFirst: (a: unknown) => h.prisma.planOrder.findFirst(a) },
      returnEntry: {
        create: async () => ({ id: 1 }),
        // closing a return is conditional on it still being open
        updateMany: async ({ where }: { where: { id: number; status: string } }) => ({ count: openReturns.delete(where.id) ? 1 : 0 }),
      },
    });
    // the real client returns a promise with .catch — the actions rely on it
    return p;
  });
});

/** Every ledger row written inside the last $transaction. */
const txWrites: Record<string, unknown>[] = [];
/** What the ledger reads as INSIDE the transaction, when another record landed
 *  between the action's first read and its lock; null = unchanged. */
const txLedger: { aggregate: ((a: unknown) => Promise<unknown>) | null; groupBy: ((a: unknown) => Promise<unknown>) | null } = { aggregate: null, groupBy: null };
/** Returns still open as far as the transaction's conditional close sees. */
const openReturns = new Set<number>();

describe("recordOutput — validation guards run before any DB write", () => {
  it("rejects an invalid date", async () => {
    const res = await recordOutput(form({ date: "not-a-date", dept: "Cut", bom: "B", item: "CF", qty: "1", planNo: "0" }));
    expect(res).toEqual({ ok: false, error: "Invalid date." });
    expect(h.prisma.handoverEntry.create).not.toHaveBeenCalled();
  });

  it("rejects an unknown department", async () => {
    const res = await recordOutput(form({ date: DATE, dept: "Foo", bom: "B", item: "CF", qty: "1", planNo: "0" }));
    expect(res).toEqual({ ok: false, error: "Invalid department." });
  });

  it("surfaces the permission error from the row's key — a transformer's is its dept's", async () => {
    h.requirePerm.mockResolvedValue({ error: "You do not have permission for this action — ask the admin." });
    const res = await recordOutput(form({ date: DATE, dept: "Cut", bom: "B", item: "CF", qty: "1", planNo: "0" }));
    expect(h.requirePerm).toHaveBeenCalledExactlyOnceWith("cut.edit");
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/permission/);
    expect(h.prisma.handoverEntry.create).not.toHaveBeenCalled();
  });

  it("rejects a missing BOM", async () => {
    const res = await recordOutput(form({ date: DATE, dept: "Cut", bom: "", item: "CF", qty: "1", planNo: "0" }));
    expect(res).toEqual({ ok: false, error: "Missing BOM." });
  });

  it("rejects an invalid component", async () => {
    const res = await recordOutput(form({ date: DATE, dept: "Cut", bom: "B", item: "ZZ", qty: "1", planNo: "0" }));
    expect(res).toEqual({ ok: false, error: "Invalid component." });
  });

  it("rejects a non-positive quantity", async () => {
    const res = await recordOutput(form({ date: DATE, dept: "Cut", bom: "B", mo: "MO-1", item: "CF", qty: "0", planNo: "0" }));
    expect(res).toEqual({ ok: false, error: "Enter a quantity greater than zero." });
  });

  it("rejects a negative plan number", async () => {
    const res = await recordOutput(form({ date: DATE, dept: "Cut", bom: "B", mo: "MO-1", item: "CF", qty: "1", planNo: "-1" }));
    expect(res).toEqual({ ok: false, error: "Invalid plan number." });
  });

  it("refuses a transformer piece with no MO before any read or write — it would count on no order", async () => {
    const res = await recordOutput(form({ date: DATE, dept: "Painting", bom: "B", item: "TC", qty: "2", planNo: "0" }));
    expect(res).toEqual({ ok: false, error: "Pick the order (MO) — every piece is recorded on the MO it was made for." });
    expect(h.prisma.masterOrder.findFirst).not.toHaveBeenCalled();
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("rejects an MO that is in no registry or plan", async () => {
    h.prisma.masterOrder.findFirst.mockResolvedValue(null);
    h.prisma.planSchedule.findFirst.mockResolvedValue(null);
    h.prisma.planOrder.findFirst.mockResolvedValue(null);
    h.prisma.handoverEntry.findFirst.mockResolvedValue(null);
    const res = await recordOutput(form({ date: DATE, dept: "Cut", bom: "B", mo: "MO-404", item: "CF", qty: "1", planNo: "0" }));
    expect(res).toEqual({ ok: false, error: "This MO is not in the orders registry or any plan." });
    expect(h.prisma.handoverEntry.create).not.toHaveBeenCalled();
  });

  it("writes a dated ledger entry on the happy path", async () => {
    h.prisma.masterOrder.findFirst.mockResolvedValue({ mo: "MO-1" });
    const res = await recordOutput(form({ date: DATE, dept: "Cut", bom: "B", mo: "MO-1", item: "CF", qty: "3", planNo: "0" }));
    expect(res).toEqual({ ok: true, ledgerId: 1 });
    expect(txWrites).toEqual([
      expect.objectContaining({ dept: "Cut", bom: "B", mo: "MO-1", item: "CF", qty: 3, planNo: 0, source: "worklist" }),
    ]);
    expect(h.revalidatePath).toHaveBeenCalled();
  });

  it("blocks a write that would break the physical chain", async () => {
    h.prisma.masterOrder.findFirst.mockResolvedValue({ mo: "MO-1" });
    h.checkOutputChain.mockResolvedValue("Cut 3 would exceed the order quantity.");
    const res = await recordOutput(form({ date: DATE, dept: "Cut", bom: "B", mo: "MO-1", item: "CF", qty: "3", planNo: "0" }));
    expect(res).toEqual({ ok: false, error: "Cut 3 would exceed the order quantity." });
    expect(h.prisma.handoverEntry.create).not.toHaveBeenCalled();
  });
});

describe("recordOutput — one MO filled ahead of its turn in the BOM", () => {
  // two open orders of BOM B, MO-1 first in the fill order (no weekly plan,
  // monthly sheet rows 1 and 2), neither cut yet
  const order = (mo: string, id: number, sheetRow: number) => ({
    mo, id, bom: "B", line: "TR", planQty: 10, kva: "1000", rating: null, excludedItems: null, includedItems: null,
    ospCF: 0, ospTC: 0, ospTN: 0, ospCB: 0, source: "November 2026", months: "November 2026", family: "", sheetMonth: "November 2026", sheetRow,
  });
  beforeEach(() => {
    h.prisma.masterOrder.findFirst.mockResolvedValue({ mo: "MO-2", bom: "B", line: "TR" });
    h.prisma.masterOrder.findMany.mockImplementation(async (q: { select?: unknown }) =>
      q.select ? [{ mo: "MO-1" }, { mo: "MO-2" }] : [order("MO-1", 1, 1), order("MO-2", 2, 2)]);
  });

  it("refuses it, naming the MO that comes first, until the person confirms", async () => {
    const res = await recordOutput(form({ date: DATE, dept: "Cut", bom: "B", mo: "MO-2", item: "CF", qty: "3", planNo: "0" }));
    expect(res.ok).toBe(false);
    expect(res.outOfOrder).toEqual([{ mo: "MO-1", room: 10 }]);
    expect(res.error).toMatch(/^MO-1 comes before MO-2 on B in the fill order/);
    expect(h.prisma.handoverEntry.create).not.toHaveBeenCalled();
  });

  it("records it once confirmed, with a note saying what it jumped over", async () => {
    const res = await recordOutput(form({ date: DATE, dept: "Cut", bom: "B", mo: "MO-2", item: "CF", qty: "3", planNo: "0", outOfOrder: "1" }));
    expect(res).toEqual({ ok: true, ledgerId: 1 });
    expect(txWrites).toEqual([expect.objectContaining({ mo: "MO-2", qty: 3, note: "Recorded out of fill order — before it: MO-1 — 10 still fit" })]);
  });

  it("asks nothing of the first MO in the fill order", async () => {
    const res = await recordOutput(form({ date: DATE, dept: "Cut", bom: "B", mo: "MO-1", item: "CF", qty: "3", planNo: "0" }));
    expect(res).toEqual({ ok: true, ledgerId: 1 });
    expect(txWrites).toEqual([expect.objectContaining({ mo: "MO-1", note: null })]);
  });
});

describe("recordOutput — a panel off a machine card takes the LV stage's key, not the bay's", () => {
  const NO = { error: "You do not have permission for this action — ask the admin." };
  /** The guard's answer for an account holding exactly these keys. */
  const holding = (...keys: string[]) => h.requirePerm.mockImplementation(async (k: string) => (keys.includes(k) ? OK_GUARD : NO));
  const panel = (dept: string) => form({ date: DATE, dept, bom: "FG-LV-1", mo: "MO-LV", item: "PNL", qty: "2", planNo: "0" });

  it.each([
    ["Cut", "lv.punching"], // the fabrication bay's punches: a panel there is punched
    ["Punching", "lv.punching"],
    ["Bending", "lv.bending"],
    ["Painting", "lv.painting"],
  ])("a panel recorded at %s asks for %s", async (dept, key) => {
    h.requirePerm.mockResolvedValue(NO);
    expect(await recordOutput(panel(dept))).toEqual({ ok: false, error: NO.error });
    expect(h.requirePerm).toHaveBeenCalledExactlyOnceWith(key);
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("a panel is not welded: Welding is no stage of its, whoever asks", async () => {
    h.prisma.masterOrder.findFirst.mockResolvedValue({ mo: "MO-LV", line: "LV", bom: "FG-LV-1" });
    expect(await recordOutput(panel("Welding"))).toEqual({ ok: false, error: "Invalid department." });
    expect(h.requirePerm).not.toHaveBeenCalled();
    expect(txWrites).toEqual([]);
  });

  it("the transformer painter's key does not record a panel; the LV painter's does", async () => {
    h.prisma.masterOrder.findFirst.mockResolvedValue({ mo: "MO-LV", line: "LV", bom: "FG-LV-1" });
    holding("painting.edit");
    expect(await recordOutput(panel("Painting"))).toEqual({ ok: false, error: NO.error });
    expect(txWrites).toEqual([]);
    holding("lv.painting");
    expect(await recordOutput(panel("Painting"))).toEqual({ ok: true, ledgerId: 1 });
    expect(txWrites).toEqual([expect.objectContaining({ dept: "Painting", mo: "MO-LV", item: "PNL", qty: 2, source: "worklist" })]);
  });

  it("and the LV key records nothing on the transformers", async () => {
    holding("lv.painting");
    const res = await recordOutput(form({ date: DATE, dept: "Painting", bom: "B", mo: "MO-1", item: "TC", qty: "1", planNo: "0" }));
    expect(res).toEqual({ ok: false, error: NO.error });
    expect(h.requirePerm).toHaveBeenCalledExactlyOnceWith("painting.edit");
  });

  it("refuses a panel on a transformer order — the row would count on the LV dashboard and show on no tracker", async () => {
    holding("lv.painting");
    h.prisma.masterOrder.findFirst.mockResolvedValue({ mo: "T-1", line: "TR", bom: "TB-1" });
    const res = await recordOutput(form({ date: DATE, dept: "Painting", bom: "TB-1", mo: "T-1", item: "PNL", qty: "2", planNo: "0" }));
    expect(res).toEqual({ ok: false, error: "T-1 is not an LV panel order." });
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
    expect(txWrites).toEqual([]);
  });

  it("refuses a transformer component on a panel order", async () => {
    holding("welding.edit");
    h.prisma.masterOrder.findFirst.mockResolvedValue({ mo: "P-1", line: "LV", bom: "FG-LV-1" });
    const res = await recordOutput(form({ date: DATE, dept: "Welding", bom: "FG-LV-1", mo: "P-1", item: "CF", qty: "1", planNo: "0" }));
    expect(res).toEqual({ ok: false, error: "P-1 is an LV panel order — panels are recorded on the LV worklists." });
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("files a panel under its order's BOM, whatever the form said", async () => {
    holding("lv.punching");
    h.prisma.masterOrder.findFirst.mockResolvedValue({ mo: "MO-LV", line: "LV", bom: "FG-LV-1" });
    const res = await recordOutput(form({ date: DATE, dept: "Punching", bom: "WRONG", mo: "MO-LV", item: "PNL", qty: "2", planNo: "0" }));
    expect(res).toEqual({ ok: true, ledgerId: 1 });
    expect(h.checkOutputChain).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ bom: "FG-LV-1", mo: "MO-LV", item: "PNL" }));
    expect(txWrites).toEqual([expect.objectContaining({ dept: "Punching", bom: "FG-LV-1", mo: "MO-LV", item: "PNL", qty: 2 })]);
    // judged again under the order's lock, inside the write — the LV tracker may be recording on it too
    expect(h.recheck).toHaveBeenCalledExactlyOnceWith(expect.anything(), { dept: "Punching", bom: "FG-LV-1", mo: "MO-LV", item: "PNL", qty: 2 });
  });

  it("takes a named press on a meter box's box and bottom cover, under punching's key — and on nothing else", async () => {
    holding("lv.punching");
    h.prisma.masterOrder.findFirst.mockResolvedValue({ mo: "MO-MB", line: "LV", bom: "FG-DMB-1" });
    const press = (item: string) => recordOutput(form({ date: DATE, dept: "Pressing", bom: "FG-DMB-1", mo: "MO-MB", item, qty: "2", planNo: "0" }));
    expect(await press("MB-BOX")).toEqual({ ok: true, ledgerId: 1 });
    expect(h.requirePerm).toHaveBeenLastCalledWith("lv.punching");
    expect(txWrites).toEqual([expect.objectContaining({ dept: "Pressing", mo: "MO-MB", item: "MB-BOX", qty: 2, source: "worklist" })]);
    expect(h.recheck).toHaveBeenCalledExactlyOnceWith(expect.anything(), { dept: "Pressing", bom: "FG-DMB-1", mo: "MO-MB", item: "MB-BOX", qty: 2 });
    expect((await press("MB-DOOR")).error).toMatch(/MO-MB Main doors is not pressed/);
    expect((await press("PNL")).error).toMatch(/MO-MB is not pressed — the press is recorded on the Box assy and the Bottom cover assy/);
    // a transformer part has no press at all
    expect(await recordOutput(form({ date: DATE, dept: "Pressing", bom: "TB-1", mo: "T-1", item: "TN", qty: "2", planNo: "0" }))).toEqual({ ok: false, error: "Invalid department." });
    expect(txWrites).toHaveLength(1);
  });

  it("takes a named press on a meter box's box and bottom cover, under punching's key — and on nothing else", async () => {
    holding("lv.punching");
    h.prisma.masterOrder.findFirst.mockResolvedValue({ mo: "MO-MB", line: "LV", bom: "FG-DMB-1" });
    const press = (item: string) => recordOutput(form({ date: DATE, dept: "Pressing", bom: "FG-DMB-1", mo: "MO-MB", item, qty: "2", planNo: "0" }));
    expect(await press("MB-BOX")).toEqual({ ok: true, ledgerId: 1 });
    expect(h.requirePerm).toHaveBeenLastCalledWith("lv.punching");
    expect(txWrites).toEqual([expect.objectContaining({ dept: "Pressing", mo: "MO-MB", item: "MB-BOX", qty: 2, source: "worklist" })]);
    expect(h.recheck).toHaveBeenCalledExactlyOnceWith(expect.anything(), { dept: "Pressing", bom: "FG-DMB-1", mo: "MO-MB", item: "MB-BOX", qty: 2 });
    expect((await press("MB-DOOR")).error).toMatch(/MO-MB Main doors is not pressed/);
    expect((await press("PNL")).error).toMatch(/MO-MB is not pressed — the press is recorded on the Box assy and the Bottom cover assy/);
    // a transformer part has no press at all
    expect(await recordOutput(form({ date: DATE, dept: "Pressing", bom: "TB-1", mo: "T-1", item: "TN", qty: "2", planNo: "0" }))).toEqual({ ok: false, error: "Invalid department." });
    expect(txWrites).toHaveLength(1);
  });

  it("writes nothing when the locked re-check refuses the panel", async () => {
    holding("lv.punching");
    h.prisma.masterOrder.findFirst.mockResolvedValue({ mo: "MO-LV", line: "LV", bom: "FG-LV-1" });
    h.recheck.mockRejectedValueOnce(new Error("Chain check: 6 punched would pass the order's 4."));
    const res = await recordOutput(form({ date: DATE, dept: "Punching", bom: "FG-LV-1", mo: "MO-LV", item: "PNL", qty: "2", planNo: "0" }));
    expect(res.ok).toBe(false);
    expect(txWrites).toEqual([]);
  });
});

describe("recordTrackerTotal — the Fab cell on the Plan Tracker, a later department's line on its Floor page", () => {
  /** The ledger rows the cell wrote, inside its transaction. */
  const written = () => txWrites;
  /** A total typed on a department's Floor page: the line of what the department before handed over. */
  const floor = (fields: Record<string, string>) => form({ source: "floor", ...fields });

  it("asks each department for its own key, and refuses an unknown one before any write", async () => {
    const keys: Record<string, string> = { Cut: "cut.edit", Welding: "welding.edit", ShotBlast: "tracker.shp", Painting: "painting.edit" };
    for (const [dept, key] of Object.entries(keys)) {
      await recordTrackerTotal(floor({ dept, bom: "B", mo: "MO-1", item: "TC", total: "5" }));
      expect(h.requirePerm).toHaveBeenLastCalledWith(key);
    }
    h.requirePerm.mockClear();
    const res = await recordTrackerTotal(form({ dept: "Foo", bom: "B", mo: "MO-1", item: "TC", total: "5" }));
    expect(res).toEqual({ ok: false, error: "Invalid department." });
    expect(h.requirePerm).not.toHaveBeenCalled();
  });

  it("the tracker's cell takes the Fab column only: it records Fabrication, from the tracker", async () => {
    h.prisma.handoverEntry.aggregate.mockResolvedValue({ _sum: { qty: 1 } });
    const res = await recordTrackerTotal(form({ dept: "Cut", bom: "B", mo: "MO-1", item: "TC", total: "4" }));
    expect(res).toEqual({ ok: true });
    expect(written()).toEqual([expect.objectContaining({ mo: "MO-1", dept: "Cut", item: "TC", qty: 3, source: "tracker" })]);
  });

  it.each(["Welding", "ShotBlast", "Painting"] as const)("refuses %s typed on the tracker — a cell or a merged row — and sends it to its Floor page", async (dept) => {
    h.prisma.handoverEntry.aggregate.mockResolvedValue({ _sum: { qty: 1 } });
    const cell = await recordTrackerTotal(form({ dept, bom: "B", mo: "MO-1", item: "TC", total: "4" }));
    expect(cell).toEqual({ ok: false, error: floorOnlyRefusal(dept) });
    expect(cell.error).toContain("recorded on the Floor");
    const row = await recordGroupOutput(form({ source: "tracker", dept, bom: "B", item: "TC", mos: "MO-1", total: "4", base: "1" }));
    expect(row).toEqual({ ok: false, error: floorOnlyRefusal(dept) });
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
    expect(written()).toEqual([]);
  });

  it("records a later department's difference on that MO, from its Floor page", async () => {
    h.prisma.handoverEntry.aggregate.mockResolvedValue({ _sum: { qty: 1 } });
    const res = await recordTrackerTotal(floor({ dept: "Welding", bom: "B", mo: "MO-1", item: "TC", total: "4" }));
    expect(res).toEqual({ ok: true });
    expect(written()).toEqual([expect.objectContaining({ mo: "MO-1", dept: "Welding", item: "TC", qty: 3, source: "floor" })]);
  });

  it("lowers a closing's own rows instead of writing a minus", async () => {
    h.prisma.handoverEntry.aggregate.mockResolvedValue({ _sum: { qty: 5 } });
    const res = await recordTrackerTotal(floor({ dept: "Painting", bom: "B", mo: "MO-1", item: "TC", total: "3" }));
    expect(res).toEqual({ ok: true });
    expect(h.takeBackRecorded).toHaveBeenCalledWith(expect.anything(), { dept: "Painting", mo: "MO-1", item: "TC", qty: 2, by: "tester", on: "the Floor" });
    expect(written()).toEqual([]);
  });

  it("records a Delivered typed on the tracker, behind the Delivered key", async () => {
    h.prisma.handoverEntry.aggregate.mockResolvedValue({ _sum: { qty: 1 } });
    const res = await recordTrackerTotal(form({ dept: "Delivered", bom: "B", mo: "MO-1", item: "CF", total: "5" }));
    expect(res).toEqual({ ok: true });
    expect(h.requirePerm).toHaveBeenLastCalledWith("tracker.delivered");
    expect(written()).toEqual([expect.objectContaining({ mo: "MO-1", dept: "Delivered", item: "CF", qty: 4, source: "tracker" })]);
  });

  it("rejects a non-integer total", async () => {
    const res = await recordTrackerTotal(floor({ dept: "ShotBlast", bom: "B", mo: "MO-1", item: "TC", total: "2.5" }));
    expect(res).toEqual({ ok: false, error: "Enter a whole number ≥ 0." });
  });

  it("does nothing when the new total equals the current one", async () => {
    h.prisma.handoverEntry.aggregate.mockResolvedValue({ _sum: { qty: 5 } });
    const res = await recordTrackerTotal(floor({ dept: "ShotBlast", bom: "B", mo: "MO-1", item: "TC", total: "5" }));
    expect(res).toEqual({ ok: false, error: "Nothing changed — the total is already 5." });
    expect(h.prisma.handoverEntry.create).not.toHaveBeenCalled();
  });

  it("refuses a total typed from a page the ledger has moved on from", async () => {
    // the page showed 10; 4 more were shot blasted since
    h.prisma.handoverEntry.aggregate.mockResolvedValue({ _sum: { qty: 14 } });
    h.prisma.masterOrder.findUnique.mockResolvedValue({ planQty: 20 });
    const res = await recordTrackerTotal(floor({ dept: "ShotBlast", bom: "B", mo: "MO-1", item: "TC", total: "11", base: "10" }));
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/now 14, not the 10 on your screen/);
    expect(h.prisma.handoverEntry.create).not.toHaveBeenCalled();
  });

  it("refuses to ADD to a cell whose ledger already stands above the order quantity, but still lets it be lowered", async () => {
    h.prisma.handoverEntry.aggregate.mockResolvedValue({ _sum: { qty: 12 } });
    h.prisma.masterOrder.findUnique.mockResolvedValue({ planQty: 10 });
    const up = await recordTrackerTotal(floor({ dept: "ShotBlast", bom: "B", mo: "MO-1", item: "TC", total: "11", base: "10" }));
    expect(up.ok).toBe(false);
    expect(up.error).toMatch(/MO-1 has 12 recorded at Shot Blast but the order is for 10/);
    expect(h.prisma.handoverEntry.create).not.toHaveBeenCalled();
    const down = await recordTrackerTotal(floor({ dept: "ShotBlast", bom: "B", mo: "MO-1", item: "TC", total: "9", base: "10" }));
    expect(down.ok).toBe(true);
    expect(written()[0]).toMatchObject({ qty: -3, note: "floor correction: total 12 → 9" });
  });

  it("records the DIFFERENCE on that MO as a dated entry when the total goes up", async () => {
    h.prisma.handoverEntry.aggregate.mockResolvedValue({ _sum: { qty: 2 } });
    const res = await recordTrackerTotal(floor({ dept: "ShotBlast", bom: "B", mo: "MO-1", item: "TN", total: "5" }));
    expect(res).toEqual({ ok: true });
    expect(written()).toEqual([expect.objectContaining({ mo: "MO-1", dept: "ShotBlast", item: "TN", qty: 3, source: "floor" })]);
  });

  it("holds the order and reads the total again before writing: a second person's same total is not counted on top", async () => {
    // both read 10 and typed 15; the first one's +5 is on the ledger by the time this one holds the lock
    h.prisma.handoverEntry.aggregate.mockResolvedValue({ _sum: { qty: 10 } });
    txLedger.aggregate = async () => ({ _sum: { qty: 15 } });
    const res = await recordTrackerTotal(floor({ dept: "Welding", bom: "B", mo: "MO-1", item: "TN", total: "15" }));
    expect(res.ok).toBe(false);
    expect(h.lockOrder).toHaveBeenCalledWith(expect.anything(), "MO-1");
    expect(written()).toEqual([]);
  });

  it("judges the chain again under the lock, through the transaction", async () => {
    h.prisma.handoverEntry.aggregate.mockResolvedValue({ _sum: { qty: 2 } });
    // clear before the lock, broken once the other record landed
    h.checkOutputChain.mockResolvedValueOnce(null).mockResolvedValueOnce("Chain check: welded must stay ≤ cut.");
    const res = await recordTrackerTotal(floor({ dept: "Welding", bom: "B", mo: "MO-1", item: "TN", total: "5" }));
    expect(res.ok).toBe(false);
    expect(h.checkOutputChain).toHaveBeenCalledTimes(2);
    // the second judgement reads through the transaction, after the lock was taken
    expect(h.checkOutputChain.mock.calls[0][1]).toBeUndefined();
    expect(h.checkOutputChain.mock.calls[1][1]).toBeDefined();
    expect(h.lockOrder.mock.invocationCallOrder[0]).toBeLessThan(h.checkOutputChain.mock.invocationCallOrder[1]);
    expect(written()).toEqual([]);
  });
});

describe("tanks (TN) are a quantity, like any other component", () => {
  beforeEach(() => {
    h.prisma.masterOrder.findFirst.mockResolvedValue({ mo: "MO-1" });
    // the log already holds MO-1 under this BOM: the line is the order's
    h.prisma.handoverEntry.findFirst.mockResolvedValue({ id: 1 });
  });

  it("welds tanks by quantity — no serial, no welder asked for", async () => {
    const res = await recordOutput(
      form({ date: DATE, dept: "Welding", bom: "B", mo: "MO-1", item: "TN", qty: "3", planNo: "0" })
    );
    expect(res).toEqual({ ok: true, ledgerId: 1 });
    expect(txWrites).toEqual([expect.objectContaining({ dept: "Welding", item: "TN", qty: 3 })]);
  });

  it("takes a fractional tank quantity, like any other component", async () => {
    const res = await recordOutput(
      form({ date: DATE, dept: "Welding", bom: "B", mo: "MO-1", item: "TN", qty: "2.5", planNo: "0" })
    );
    expect(res.ok).toBe(true);
  });

  it("lets a BOM group row paint tanks", async () => {
    // painting is capped at what shot blast delivered
    h.prisma.handoverEntry.groupBy.mockResolvedValue([
      { mo: "MO-1", dept: "Welding", _sum: { qty: 5 } },
      { mo: "MO-1", dept: "ShotBlast", _sum: { qty: 5 } },
      { mo: "MO-1", dept: "Painting", _sum: { qty: 0 } },
    ]);
    const res = await recordGroupOutput(
      form({ dept: "Painting", bom: "B", item: "TN", qty: "2", mos: "MO-1" })
    );
    expect(res.ok).toBe(true);
    expect(txWrites).toEqual([expect.objectContaining({ dept: "Painting", item: "TN", qty: 2 })]);
  });

  it("returns a tank from painting as a quantity", async () => {
    h.prisma.handoverEntry.groupBy.mockResolvedValue([
      { dept: "Welding", _sum: { qty: 5 } },
      { dept: "ShotBlast", _sum: { qty: 5 } },
      { dept: "Painting", _sum: { qty: 0 } },
    ]);
    const res = await returnToUpstream(form({ fromDept: "Painting", bom: "B", mo: "MO-1", item: "TN", qty: "1", reason: "leak" }));
    expect(res.ok).toBe(true);
  });
});

describe("returnToUpstream — can only return what is waiting", () => {
  beforeEach(() => {
    // the log already holds MO-1 under this BOM: the line is the order's
    h.prisma.handoverEntry.findFirst.mockResolvedValue({ id: 1 });
  });

  it("rejects a department with no upstream (Cut)", async () => {
    const res = await returnToUpstream(form({ fromDept: "Cut", bom: "B", item: "CF", qty: "1", reason: "x" }));
    expect(res).toEqual({ ok: false, error: "Invalid department." });
  });

  it("refuses to return more than the queue holds", async () => {
    // Welding returns upstream to Cut: available = cut(5) − welding(0) = 5
    h.prisma.handoverEntry.groupBy.mockResolvedValue([
      { dept: "Cut", _sum: { qty: 5 } },
      { dept: "Welding", _sum: { qty: 0 } },
    ]);
    const res = await returnToUpstream(form({ fromDept: "Welding", bom: "B", mo: "MO-1", item: "CF", qty: "10", reason: "bad weld" }));
    expect(res).toEqual({ ok: false, error: "Only 5 pcs are waiting in this queue — cannot return 10." });
  });

  it("requires a reason", async () => {
    const res = await returnToUpstream(form({ fromDept: "Welding", bom: "B", mo: "MO-1", item: "CF", qty: "1", reason: "" }));
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/reason/);
  });
});

/* Recording on the WEEKLY plan's sheet — under the cutting machines on the
   floor only. It reuses the group distribution (a weekly cell aggregates the
   orders that delivery day owes) with ADD semantics; the Plan Tracker's own
   weekly view, and its merged rows, read only. */
describe("recordGroupOutput — a BOM's merged row", () => {
  const ORDER = { mo: "MO-1", bom: "B-1", planQty: 10, ospCF: 0, ospTC: 0, ospTN: 0, ospCB: 0, excludedItems: null, kva: "1000", rating: null };
  const weeklyForm = (over: Record<string, string> = {}) =>
    form({ dept: "Welding", bom: "B-1", item: "CF", mos: "MO-1", qty: "3", ...over });

  beforeEach(() => {
    h.prisma.masterOrder.findMany.mockResolvedValue([ORDER]);
    // 5 already cut, nothing welded — welding headroom is 5
    h.prisma.handoverEntry.groupBy.mockResolvedValue([{ mo: "MO-1", dept: "Cut", _sum: { qty: 5 } }]);
  });

  describe("a typed total — a Floor page's merged line", () => {
    // a weekly plan: MO-2 still owes 3 welded CF, MO-1 nothing
    const week = {
      planNo: 32, planNos: [32], currentPlanNo: 32, req: 0, covered: 0,
      days: [{ iso: "2026-08-11", label: "", isToday: false, isPast: false, req: 0, covered: 0, items: ["CF"], rows: [{ bom: "B-1", soi: null, description: null, urgent: false, mos: ["MO-2"], req: 3, items: { CF: { req: 3, na: 0, osp: 0, over: 0, cut: 3, weld: 0, shb: 0, finish: 0, delivered: 0, mos: ["MO-2"] } } }] }],
    };
    const trackerForm = (over: Record<string, string> = {}) => {
      const fd = weeklyForm({ source: "floor", mos: "MO-1,MO-2", total: "4", base: "0", ...over });
      fd.delete("qty");
      return fd;
    };
    beforeEach(() => {
      h.getWeekPlansAsking.mockResolvedValue([week.days]);
      h.prisma.masterOrder.findMany.mockResolvedValue([ORDER, { ...ORDER, mo: "MO-2" }]);
      h.prisma.handoverEntry.groupBy.mockResolvedValue([
        { mo: "MO-1", dept: "Cut", _sum: { qty: 5 } },
        { mo: "MO-2", dept: "Cut", _sum: { qty: 5 } },
      ]);
    });

    it("fills what the weekly plan still asks of each MO first, then the fill order", async () => {
      const res = await recordGroupOutput(trackerForm());
      expect(res.ok).toBe(true);
      expect(h.requirePerm).toHaveBeenCalledWith("welding.edit");
      expect(h.getWeekPlansAsking).toHaveBeenCalledWith(expect.arrayContaining(["MO-1", "MO-2"]));
      expect(txWrites.map((w) => [w.mo, w.qty, w.source])).toEqual([["MO-1", 1, "floor"], ["MO-2", 3, "floor"]]);
      expect(String(txWrites[0].note)).toContain("the weekly plans' MOs first, oldest week first");
    });

    it("fills the OLDEST weekly plan's MOs before a newer plan's", async () => {
      // the older plan asks 3 of MO-2, the newer one 3 of MO-1: 3 typed all go to MO-2
      const cell = (mo: string) => ({ req: 3, na: 0, osp: 0, over: 0, cut: 3, weld: 0, shb: 0, finish: 0, delivered: 0, mos: [mo] });
      const daysOf = (mo: string) => [{ ...week.days[0], rows: [{ ...week.days[0].rows[0], mos: [mo], items: { CF: cell(mo) } }] }];
      h.getWeekPlansAsking.mockResolvedValue([daysOf("MO-2"), daysOf("MO-1")]);
      const res = await recordGroupOutput(trackerForm({ total: "3" }));
      expect(res.ok).toBe(true);
      expect(txWrites.map((w) => [w.mo, w.qty])).toEqual([["MO-2", 3]]);
    });

    it("refuses a total typed over a group that moved since, and a total equal to the group's", async () => {
      expect((await recordGroupOutput(trackerForm({ base: "2" }))).error).toMatch(/not the 2 on your screen/);
      expect((await recordGroupOutput(trackerForm({ total: "0" }))).error).toMatch(/Nothing changed/);
      expect((await recordGroupOutput(trackerForm({ total: "-1" }))).error).toMatch(/whole number/);
      expect(txWrites).toHaveLength(0);
    });
  });

  it("asks for the department's own permission — the floor's", async () => {
    await recordGroupOutput(weeklyForm());
    expect(h.requireDeptEdit).toHaveBeenCalledWith("Welding");
  });

  it("refuses before any write when that permission is missing", async () => {
    h.requireDeptEdit.mockResolvedValue({ error: "You do not have permission for this action — ask the admin." });
    const res = await recordGroupOutput(weeklyForm());
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/permission/);
    expect(txWrites).toHaveLength(0);
  });

  it("writes a quantity as the floor's, on the MO", async () => {
    const res = await recordGroupOutput(weeklyForm());
    expect(res.ok).toBe(true);
    expect(txWrites).toHaveLength(1);
    expect(txWrites[0]).toMatchObject({ dept: "Welding", bom: "B-1", mo: "MO-1", item: "CF", qty: 3, source: "worklist" });
    expect(h.lockOrders).toHaveBeenCalledWith(expect.anything(), ["MO-1"]);
  });

  it("saves nothing when a member's totals moved between the spread and the lock", async () => {
    // someone welded 2 more on MO-1 meanwhile: the room the spread counted on is gone
    txLedger.groupBy = async () => [{ mo: "MO-1", dept: "Cut", _sum: { qty: 10 } }, { mo: "MO-1", dept: "Welding", _sum: { qty: 9 } }];
    const res = await recordGroupOutput(weeklyForm());
    expect(res.ok).toBe(false);
    expect(txWrites).toHaveLength(0);
  });

  it("refuses a group whose MO exists nowhere — a mistyped MO would take every piece the real ones cannot", async () => {
    h.prisma.planSchedule.findFirst.mockResolvedValue(null);
    h.prisma.planOrder.findFirst.mockResolvedValue(null);
    h.prisma.handoverEntry.findFirst.mockResolvedValue(null);
    const res = await recordGroupOutput(weeklyForm({ mos: "MO-1,MO-9", qty: "5" }));
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/MO-9|not on B-1, or is in no plan or log/);
    expect(txWrites).toHaveLength(0);
  });

  it("rejects a zero or fractional quantity", async () => {
    for (const qty of ["0", "1.5", "-1.5", ""]) {
      txWrites.length = 0;
      const res = await recordGroupOutput(weeklyForm({ qty }));
      expect(res.ok).toBe(false);
      expect(txWrites).toHaveLength(0);
    }
  });

  it("splits over the orders the day owes, and never past the chain", async () => {
    h.prisma.masterOrder.findMany.mockResolvedValue([ORDER, { ...ORDER, mo: "MO-2" }]);
    h.prisma.handoverEntry.groupBy.mockResolvedValue([
      { mo: "MO-1", dept: "Cut", _sum: { qty: 2 } }, // welding headroom 2
      { mo: "MO-2", dept: "Cut", _sum: { qty: 4 } }, // welding headroom 4
    ]);
    const res = await recordGroupOutput(weeklyForm({ mos: "MO-1,MO-2", qty: "5" }));
    expect(res.ok).toBe(true);
    expect(txWrites.map((w) => [w.mo, w.qty])).toEqual([["MO-1", 2], ["MO-2", 3]]);
  });

  it("saves nothing at all when the quantity does not fit the chain", async () => {
    const res = await recordGroupOutput(weeklyForm({ qty: "9" })); // headroom is 5
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/Only 5 pcs fit/);
    expect(txWrites).toHaveLength(0);
  });

  describe("a minus — the supervisor's correction", () => {
    beforeEach(() => {
      h.prisma.masterOrder.findMany.mockResolvedValue([ORDER, { ...ORDER, mo: "MO-2" }]);
      h.prisma.handoverEntry.groupBy.mockResolvedValue([
        { mo: "MO-1", dept: "Cut", _sum: { qty: 5 } },
        { mo: "MO-1", dept: "Welding", _sum: { qty: 4 } },
        { mo: "MO-1", dept: "ShotBlast", _sum: { qty: 1 } }, // 3 can come back off MO-1
        { mo: "MO-2", dept: "Cut", _sum: { qty: 5 } },
        { mo: "MO-2", dept: "Welding", _sum: { qty: 2 } }, // 2 off MO-2
      ]);
    });

    it("comes off the orders filled last, as negative rows marked as a correction", async () => {
      const res = await recordGroupOutput(weeklyForm({ mos: "MO-1,MO-2", qty: "-4" }));
      expect(res.ok).toBe(true);
      expect(txWrites.map((w) => [w.mo, w.qty])).toEqual([["MO-2", -2], ["MO-1", -2]]);
      expect(String(txWrites[0].note)).toMatch(/^correction · group record on B-1/);
    });

    it("never takes back what the next stage already took — and then saves nothing", async () => {
      const res = await recordGroupOutput(weeklyForm({ mos: "MO-1,MO-2", qty: "-6" }));
      expect(res).toEqual({ ok: false, error: "Only 5 pcs can be taken back — the rest already moved on to the next stage. Nothing was saved." });
      expect(txWrites).toHaveLength(0);
    });

    it("lowers a closing's own records — its Close-out row follows — instead of writing a minus", async () => {
      h.prisma.handoverEntry.groupBy.mockResolvedValue([
        { mo: "MO-1", dept: "Cut", _sum: { qty: 5 } },
        { mo: "MO-1", dept: "Welding", _sum: { qty: 5 } },
        { mo: "MO-1", dept: "ShotBlast", _sum: { qty: 3 } }, // 2 welded not yet shot blasted
        { mo: "MO-1", dept: "Painting", _sum: { qty: 3 } },
      ]);
      expect((await recordGroupOutput(weeklyForm({ dept: "Painting", item: "TC", qty: "-2" }))).ok).toBe(true);
      expect(h.takeBackRecorded).toHaveBeenLastCalledWith(expect.anything(), { dept: "Painting", mo: "MO-1", item: "TC", qty: 2, by: "tester" });
      expect((await recordGroupOutput(weeklyForm({ dept: "ShotBlast", item: "CF", qty: "-1" }))).ok).toBe(true);
      expect(h.takeBackRecorded).toHaveBeenCalledTimes(2);
      expect(txWrites).toHaveLength(0);
      // a welded tank is a quantity like any other: its correction is a minus row
      expect(await recordGroupOutput(weeklyForm({ item: "TN", qty: "-1" }))).toEqual({ ok: true });
      expect(h.takeBackRecorded).toHaveBeenCalledTimes(2);
      expect(txWrites).toEqual([expect.objectContaining({ dept: "Welding", item: "TN", qty: -1 })]);
    });
  });
});

describe("redeliverReturn", () => {
  const ret = { id: 5, status: "open", fromDept: "Welding", toDept: "Cut", mo: "MO-1", bom: "B", item: "CF", qty: 3, reason: "burr" };

  it("credits the upstream department and closes the return", async () => {
    h.prisma.returnEntry.findUnique.mockResolvedValue(ret);
    openReturns.add(5);
    const res = await redeliverReturn(form({ id: "5" }));
    expect(res).toEqual({ ok: true, ledgerId: 1 });
    expect(txWrites).toEqual([expect.objectContaining({ dept: "Cut", qty: 3, source: "return" })]);
  });

  it("credits it once when a second screen re-delivers the same return", async () => {
    h.prisma.returnEntry.findUnique.mockResolvedValue(ret);
    // both read it open; the first closed it before this write
    const res = await redeliverReturn(form({ id: "5" }));
    expect(res).toEqual({ ok: false, error: "Already re-delivered." });
    expect(txWrites).toEqual([]);
  });
});


describe("an order on hold takes no record until it is released — every recording path", () => {
  const HELD = { mo: "MO-1", bom: "B-1", line: "TR", planQty: 10, ospCF: 0, ospTC: 0, ospTN: 0, ospCB: 0, excludedItems: null, kva: "1000", rating: null, holdAt: new Date("2026-11-10T08:00:00Z") };
  const REFUSAL = "MO-1 is on hold — release it on the Plan Tracker first.";

  it("refuses a worklist or machine card's record before the chain is read", async () => {
    h.prisma.masterOrder.findFirst.mockResolvedValue(HELD);
    const res = await recordOutput(form({ date: DATE, dept: "Welding", bom: "B-1", mo: "MO-1", item: "TC", qty: "2", planNo: "0" }));
    expect(res).toEqual({ ok: false, error: REFUSAL });
    expect(h.checkOutputChain).not.toHaveBeenCalled();
    expect(txWrites).toHaveLength(0);
  });

  it("refuses a typed total both ways — a higher total and a correction — on the tracker's cell and a Floor line alike", async () => {
    h.prisma.masterOrder.findUnique.mockResolvedValue(HELD);
    h.prisma.handoverEntry.aggregate.mockResolvedValue({ _sum: { qty: 4 } });
    for (const total of ["6", "2"]) {
      expect(await recordTrackerTotal(form({ dept: "Cut", bom: "B-1", mo: "MO-1", item: "TC", total }))).toEqual({ ok: false, error: REFUSAL });
      expect(await recordTrackerTotal(form({ source: "floor", dept: "Welding", bom: "B-1", mo: "MO-1", item: "TC", total }))).toEqual({ ok: false, error: REFUSAL });
    }
    expect(h.takeBackRecorded).not.toHaveBeenCalled();
    expect(txWrites).toHaveLength(0);
  });

  it("leaves a held MO out of a merged row's spread: the pieces go on the others, and come off the others", async () => {
    h.prisma.masterOrder.findMany.mockResolvedValue([HELD, { ...HELD, mo: "MO-2", holdAt: null }]);
    h.prisma.handoverEntry.groupBy.mockResolvedValue([
      { mo: "MO-1", dept: "Cut", _sum: { qty: 5 } }, { mo: "MO-1", dept: "Welding", _sum: { qty: 2 } },
      { mo: "MO-2", dept: "Cut", _sum: { qty: 5 } }, { mo: "MO-2", dept: "Welding", _sum: { qty: 1 } },
    ]);
    h.getWeekPlansAsking.mockResolvedValue([]);
    const typed = (total: string) => recordGroupOutput(form({ source: "floor", dept: "Welding", bom: "B-1", item: "CF", mos: "MO-1,MO-2", total, base: "3" }));
    // MO-1 comes first in the fill order and has room for 3 — on hold, it takes none
    expect((await typed("5")).ok).toBe(true);
    expect(txWrites.map((w) => [w.mo, w.qty])).toEqual([["MO-2", 2]]);
    // more than the free MO has room for is refused whole, and says why
    txWrites.length = 0;
    expect((await typed("8")).error).toBe("Only 4 pcs fit across this group (chain limits: upstream done / order quantities) — nothing was saved. MO-1 is on hold and is left as it is.");
    // a correction comes off the free MO only, never the held one
    expect((await typed("1")).error).toBe("Only 1 pcs can be taken back — the rest already moved on to the next stage. Nothing was saved. MO-1 is on hold and is left as it is.");
    expect(txWrites).toHaveLength(0);
  });

  it("refuses a merged row whose every MO is on hold", async () => {
    h.prisma.masterOrder.findMany.mockResolvedValue([HELD, { ...HELD, mo: "MO-2" }]);
    h.prisma.handoverEntry.groupBy.mockResolvedValue([{ mo: "MO-1", dept: "Cut", _sum: { qty: 5 } }, { mo: "MO-2", dept: "Cut", _sum: { qty: 5 } }]);
    expect(await recordGroupOutput(form({ source: "floor", dept: "Welding", bom: "B-1", item: "CF", mos: "MO-1,MO-2", total: "2", base: "0" }))).toEqual({ ok: false, error: "Every order of B-1 is on hold — release one on the Plan Tracker first." });
    h.prisma.masterOrder.findMany.mockResolvedValue([HELD]);
    expect(await recordGroupOutput(form({ dept: "Welding", bom: "B-1", item: "CF", mos: "MO-1", qty: "2" }))).toEqual({ ok: false, error: REFUSAL });
    expect(txWrites).toHaveLength(0);
  });

  it("sends nothing back upstream and re-delivers nothing on it", async () => {
    h.orderHoldError.mockResolvedValue(REFUSAL);
    h.prisma.masterOrder.findUnique.mockResolvedValue(HELD);
    h.prisma.handoverEntry.groupBy.mockResolvedValue([{ dept: "Cut", _sum: { qty: 5 } }]);
    expect(await returnToUpstream(form({ fromDept: "Welding", bom: "B-1", mo: "MO-1", item: "TC", qty: "1", reason: "burr" }))).toEqual({ ok: false, error: REFUSAL });
    expect(h.orderHoldError).toHaveBeenLastCalledWith("MO-1");
    h.prisma.returnEntry.findUnique.mockResolvedValue({ id: 5, status: "open", toDept: "Cut", fromDept: "Welding", bom: "B-1", mo: "MO-1", item: "TC", qty: 1, reason: "burr" });
    openReturns.add(5);
    expect(await redeliverReturn(form({ id: "5" }))).toEqual({ ok: false, error: REFUSAL });
    expect(openReturns.has(5)).toBe(true);
    expect(txWrites).toHaveLength(0);
  });
});

describe("one rule for the two finishing stages — every recording path", () => {
  it("refuses painting the core frame on a worklist line and a merged worklist row", async () => {
    const cf = "CF is shot blasted, not painted — record it on the SHB cell.";
    expect(await recordOutput(form({ date: DATE, dept: "Painting", bom: "B", mo: "MO-1", item: "CF", qty: "1", planNo: "0" }))).toEqual({ ok: false, error: cf });
    expect(await recordGroupOutput(form({ dept: "Painting", bom: "B", item: "CF", mos: "MO-1", qty: "1" }))).toEqual({ ok: false, error: cf });
    expect(h.prisma.handoverEntry.create).not.toHaveBeenCalled();
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("recordOutput — the plan it files under", () => {
  beforeEach(() => {
    h.prisma.masterOrder.findFirst.mockResolvedValue({ mo: "MO-1", bom: "B" });
  });
  it("creates the global bucket (plan 0) when it is missing", async () => {
    expect(await recordOutput(form({ date: DATE, dept: "Cut", bom: "B", mo: "MO-1", item: "CF", qty: "1", planNo: "0" }))).toMatchObject({ ok: true });
    expect(h.prisma.plan.upsert).toHaveBeenCalledExactlyOnceWith({ where: { planNo: 0 }, create: { planNo: 0, startDate: new Date(`${DATE}T00:00:00.000Z`) }, update: {} });
    expect(h.prisma.plan.findUnique).not.toHaveBeenCalled();
  });
  it("refuses a plan number that was never imported instead of creating it", async () => {
    h.prisma.plan.findUnique.mockResolvedValue(null);
    expect(await recordOutput(form({ date: DATE, dept: "Cut", bom: "B", mo: "MO-1", item: "CF", qty: "1", planNo: "77" }))).toEqual({ ok: false, error: "Plan 77 does not exist — refresh the page." });
    expect(h.prisma.plan.upsert).not.toHaveBeenCalled();
    expect(txWrites).toEqual([]);
    h.prisma.plan.findUnique.mockResolvedValue({ planNo: 77 });
    expect(await recordOutput(form({ date: DATE, dept: "Cut", bom: "B", mo: "MO-1", item: "CF", qty: "1", planNo: "77" }))).toMatchObject({ ok: true });
    expect(txWrites[0]).toMatchObject({ planNo: 77 });
  });
});

describe("recordGroupOutput — a panel order is not a transformer order", () => {
  it("refuses a merged row that holds an LV order", async () => {
    h.prisma.masterOrder.findMany.mockResolvedValue([
      { mo: "MO-1", bom: "B", line: "TR", planQty: 5, status: "open", ospCF: 0, ospTC: 0, ospTN: 0, ospCB: 0, excludedItems: null, includedItems: null, kva: "", rating: null },
      { mo: "P-1", bom: "B", line: "LV", planQty: 5, status: "open", ospCF: 0, ospTC: 0, ospTN: 0, ospCB: 0, excludedItems: null, includedItems: null, kva: "", rating: null },
    ]);
    const res = await recordGroupOutput(form({ dept: "Cut", bom: "B", item: "CF", mos: "MO-1,P-1", qty: "4" }));
    expect(res).toEqual({ ok: false, error: "P-1 is an LV panel order — panels are recorded on the LV worklists." });
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("refuses a Plan Tracker cell typed on an LV order — a transformer key writes nothing onto a panel MO", async () => {
    h.prisma.masterOrder.findUnique.mockResolvedValue({ planQty: 10, line: "LV" });
    const res = await recordTrackerTotal(form({ dept: "Cut", bom: "LVB-1", mo: "P-100", item: "TC", total: "5" }));
    expect(res).toEqual({ ok: false, error: "P-100 is an LV panel order — panels are recorded on the LV worklists." });
    expect(h.checkOutputChain).not.toHaveBeenCalled();
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("returnToUpstream — the line is the order's", () => {
  it("refuses a BOM that is not the MO's, and an MO unknown to the registry and the log", async () => {
    h.prisma.masterOrder.findUnique.mockResolvedValue({ bom: "B1" });
    h.prisma.handoverEntry.findFirst.mockResolvedValue(null);
    h.prisma.planSchedule.findFirst.mockResolvedValue(null);
    expect(await returnToUpstream(form({ fromDept: "Welding", bom: "B9", mo: "MO-1", item: "CF", qty: "1", reason: "burrs" }))).toEqual({ ok: false, error: "MO-1 is on BOM B1, not B9." });
    h.prisma.masterOrder.findUnique.mockResolvedValue(null);
    h.prisma.handoverEntry.findFirst.mockResolvedValue(null);
    expect(await returnToUpstream(form({ fromDept: "Welding", bom: "B9", mo: "MO-X", item: "CF", qty: "1", reason: "burrs" }))).toEqual({ ok: false, error: "MO-X is not in the orders registry or the log for B9." });
    expect(h.prisma.handoverEntry.groupBy).not.toHaveBeenCalled();
    expect(h.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("takes the plan sheet's spelling of the BOM when a plan holds the MO under it", async () => {
    // the registry spells it B1; the worklist row comes from a plan that wrote B-1
    h.prisma.masterOrder.findUnique.mockResolvedValue({ bom: "B1" });
    h.prisma.handoverEntry.findFirst.mockResolvedValue(null);
    h.prisma.planSchedule.findFirst.mockResolvedValue({ id: 5 });
    const res = await returnToUpstream(form({ fromDept: "Welding", bom: "B-1", mo: "MO-1", item: "CF", qty: "1", reason: "burrs" }));
    expect(res.error ?? "").not.toMatch(/is on BOM/);
    expect(h.prisma.planSchedule.findFirst).toHaveBeenCalledWith({ where: { bom: "B-1", mo: "MO-1" }, select: { id: true } });
  });
});

describe("Fabrication is no longer held to the nesting sheet", () => {
  const ORDER = { mo: "MO-1", bom: "B-1", planQty: 40, ospCF: 0, ospTC: 0, ospTN: 0, ospCB: 0, excludedItems: null, kva: "1000", rating: null };

  beforeEach(() => {
    h.prisma.masterOrder.findMany.mockResolvedValue([ORDER, { ...ORDER, mo: "MO-2" }]);
    h.prisma.masterOrder.findFirst.mockResolvedValue({ mo: "MO-1", bom: "B-1" });
    h.prisma.materialUsage.findMany.mockResolvedValue([]); // nothing nested at all
  });

  it("records a cut on an order with nothing nested — its material is entered on the 🧱 afterwards", async () => {
    expect(await recordGroupOutput(form({ dept: "Cut", bom: "B-1", item: "TN", mos: "MO-1", qty: "5" }))).toMatchObject({ ok: true });
    expect(txWrites.map((w) => [w.mo, w.qty])).toEqual([["MO-1", 5]]);
    expect(await recordOutput(form({ date: DATE, dept: "Cut", bom: "B-1", mo: "MO-1", item: "TN", qty: "5", planNo: "0" }))).toMatchObject({ ok: true });
    expect(h.prisma.materialUsage.findMany).not.toHaveBeenCalled();
  });

  it("spreads a day's pieces over the orders by the chain alone", async () => {
    const res = await recordGroupOutput(form({ dept: "Cut", bom: "B-1", item: "TN", mos: "MO-1,MO-2", qty: "8" }));
    expect(res.ok).toBe(true);
    expect(txWrites.reduce((n, w) => n + Number(w.qty), 0)).toBe(8);
  });
});

describe("addOutsidePlanWork — Fabrication's own list of work outside the week", () => {
  const ORDER = { mo: "MO-1", bom: "B-1", line: "TR", status: "open", holdAt: null, planQty: 40, ospCF: 0, ospTC: 0, ospTN: 0, ospCB: 0, excludedItems: null, includedItems: null, kva: "1000", rating: null };
  const add = (over: Record<string, string> = {}) => addOutsidePlanWork(form({ mo: "mo-1", item: "TN", qty: "10", ...over }));

  beforeEach(() => {
    h.prisma.masterOrder.findUnique.mockResolvedValue(ORDER);
    h.prisma.plan.findFirst.mockResolvedValue({ planNo: 35 });
    h.prisma.planSchedule.findFirst.mockResolvedValue(null);
    h.prisma.handoverEntry.aggregate.mockResolvedValue({ _sum: { qty: 25 } });
    h.prisma.worklistPush.findUnique.mockResolvedValue(null);
  });

  it("puts the line on with the Cut key, counting only what is cut from now on", async () => {
    expect(await add()).toEqual({ ok: true });
    expect(h.requireDeptEdit).toHaveBeenCalledWith("Cut");
    expect(h.prisma.worklistPush.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { dept_mo_item: { dept: "Cut", mo: "MO-1", item: "TN" } },
      create: expect.objectContaining({ dept: "Cut", bom: "B-1", mo: "MO-1", item: "TN", qty: 10, baseDone: 25 }),
    }));
  });

  it("adds to what a line already on the list has open, never past what the order owes", async () => {
    // the Plan Tracker pushed 12 when 20 were cut; 25 are cut now, so 7 are still open
    h.prisma.worklistPush.findUnique.mockResolvedValue({ qty: 12, baseDone: 20 });
    expect(await add({ qty: "8" })).toEqual({ ok: true });
    expect(h.prisma.worklistPush.upsert.mock.calls[0][0].update).toMatchObject({ qty: 15, baseDone: 25 });
    expect(await add({ qty: "9" })).toEqual({ ok: false, error: "Only 15 TN of MO-1 are still to cut, and 7 are already on the list." });
  });

  it("refuses more than the order still owes, a line on this week's plan, and an order not open", async () => {
    expect(await add({ qty: "16" })).toEqual({ ok: false, error: "Only 15 TN of MO-1 are still to cut." });
    h.prisma.planSchedule.findFirst.mockResolvedValueOnce({ id: 1 });
    expect((await add()).error).toMatch(/on this week's plan \(plan 35\) — record it on the weekly plan above/);
    h.prisma.masterOrder.findUnique.mockResolvedValueOnce({ ...ORDER, holdAt: new Date() });
    expect((await add()).error).toMatch(/on hold/);
    h.prisma.masterOrder.findUnique.mockResolvedValueOnce(null);
    expect((await add()).error).toBe("MO-1 is not on the Plan Tracker.");
    expect(h.prisma.worklistPush.upsert).not.toHaveBeenCalled();
  });

  it("asks for the Fabrication key", async () => {
    h.requireDeptEdit.mockResolvedValueOnce({ error: "You do not have permission for this action — ask the admin." });
    expect((await add()).ok).toBe(false);
    expect(h.prisma.worklistPush.upsert).not.toHaveBeenCalled();
  });
});

describe("the night shift's output is recorded the next morning — every recording path", () => {
  const NIGHT = { date: new Date(`${YESTERDAY}T00:00:00.000Z`), shift: "S11" };
  const ORDER = { mo: "MO-1", bom: "B-1", planQty: 10, ospCF: 0, ospTC: 0, ospTN: 0, ospCB: 0, excludedItems: null, kva: "1000", rating: null };

  it("a total typed before the cut-off lands on the working day before, on its night shift; after it, on today's day shift", async () => {
    h.prisma.handoverEntry.aggregate.mockResolvedValue({ _sum: { qty: 2 } });
    h.slot.mockResolvedValue(slotOf(YESTERDAY, "S11"));
    expect(await recordTrackerTotal(form({ source: "floor", dept: "Welding", bom: "B", mo: "MO-1", item: "TN", total: "5" }))).toEqual({ ok: true });
    expect(txWrites).toEqual([expect.objectContaining({ ...NIGHT, qty: 3 })]);
    // the plan it is filed under is the plan of the day it counts on
    expect(h.prisma.plan.upsert).toHaveBeenCalledWith(expect.objectContaining({ create: { planNo: 0, startDate: NIGHT.date } }));
    txWrites.length = 0;
    h.slot.mockResolvedValue(slotOf(TODAY, "S9"));
    h.prisma.handoverEntry.aggregate.mockResolvedValue({ _sum: { qty: 5 } });
    expect(await recordTrackerTotal(form({ source: "floor", dept: "Welding", bom: "B", mo: "MO-1", item: "TN", total: "6" }))).toEqual({ ok: true });
    expect(txWrites).toEqual([expect.objectContaining({ date: new Date(`${TODAY}T00:00:00.000Z`), shift: "S9", qty: 1 })]);
  });

  it("a merged line's figure, a return and its re-delivery follow the same day and shift", async () => {
    h.slot.mockResolvedValue(slotOf(YESTERDAY, "S11"));
    h.prisma.masterOrder.findMany.mockResolvedValue([ORDER]);
    h.prisma.handoverEntry.groupBy.mockResolvedValue([{ mo: "MO-1", dept: "Cut", _sum: { qty: 5 } }]);
    expect((await recordGroupOutput(form({ dept: "Welding", bom: "B-1", item: "CF", mos: "MO-1", qty: "3" }))).ok).toBe(true);
    expect(txWrites).toEqual([expect.objectContaining({ ...NIGHT, mo: "MO-1", qty: 3 })]);

    txWrites.length = 0;
    h.prisma.handoverEntry.findFirst.mockResolvedValue({ id: 1 });
    h.prisma.handoverEntry.groupBy.mockResolvedValue([{ dept: "Cut", _sum: { qty: 5 } }, { dept: "Welding", _sum: { qty: 0 } }]);
    expect((await returnToUpstream(form({ fromDept: "Welding", bom: "B-1", mo: "MO-1", item: "CF", qty: "2", reason: "burr" }))).ok).toBe(true);
    expect(txWrites).toEqual([expect.objectContaining({ ...NIGHT, dept: "Cut", qty: -2, source: "return" })]);

    txWrites.length = 0;
    h.prisma.returnEntry.findUnique.mockResolvedValue({ id: 5, status: "open", fromDept: "Welding", toDept: "Cut", mo: "MO-1", bom: "B-1", item: "CF", qty: 2, reason: "burr" });
    openReturns.add(5);
    expect((await redeliverReturn(form({ id: "5" }))).ok).toBe(true);
    expect(txWrites).toEqual([expect.objectContaining({ ...NIGHT, dept: "Cut", qty: 2, source: "return" })]);
  });

  it("a record that names its day asks the rule with that day and the shift it says", async () => {
    h.prisma.masterOrder.findFirst.mockResolvedValue({ mo: "MO-1" });
    // a machine card's record of today, typed before the cut-off: the rule moves it to the night before
    h.datedSlot.mockResolvedValueOnce(slotOf(YESTERDAY, "S11"));
    expect((await recordOutput(form({ date: TODAY, dept: "Cut", bom: "B", mo: "MO-1", item: "CF", qty: "3", planNo: "0" }))).ok).toBe(true);
    expect(h.datedSlot).toHaveBeenLastCalledWith(TODAY, "");
    expect(txWrites).toEqual([expect.objectContaining({ ...NIGHT, qty: 3 })]);
    // the assistant's dated row with its shift said outright
    txWrites.length = 0;
    expect((await recordOutput(form({ date: DATE, shift: "S11", dept: "Cut", bom: "B", mo: "MO-1", item: "CF", qty: "1", planNo: "0" }))).ok).toBe(true);
    expect(h.datedSlot).toHaveBeenLastCalledWith(DATE, "S11");
    expect(txWrites).toEqual([expect.objectContaining({ date: new Date(`${DATE}T00:00:00.000Z`), shift: "S11" })]);
  });

  it("asks the rule only once the record may be made", async () => {
    h.requirePerm.mockResolvedValue({ error: "Not allowed." });
    expect(await recordOutput(form({ date: TODAY, dept: "Cut", bom: "B", mo: "MO-1", item: "CF", qty: "3", planNo: "0" }))).toEqual({ ok: false, error: "Not allowed." });
    expect(h.datedSlot).not.toHaveBeenCalled();
  });
});
