import { beforeEach, describe, expect, it, vi } from "vitest";

// The Floor's screens read by the assistant through their own loaders: the
// transformer departments' worklists, the panels' stage worklists, the weekly
// plan's capacity check, the shift log's history and the Close-out log's open rows —
// each shaped for the model and closed where the screen is hidden.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    welding: fn(), shotblast: fn(), painting: fn(), notes: fn(), returns: fn(), extras: fn(), runOrder: fn(),
    lv: fn(), capacity: fn(), planNos: fn(), currentPlan: fn(), history: fn(), productivity: fn(),
    floorList: fn(), lvFloorList: fn(), floorLots: fn(), floorToday: fn(), openCloseout: fn(), closeoutNotes: fn(),
    lines: [] as string[],
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/line", () => ({ withLine: (line: string, f: () => unknown) => { h.lines.push(line); return f(); } }));
vi.mock("@/lib/server/execution", () => ({ getWeldingQueue: h.welding, getShotBlastQueue: h.shotblast, getPaintingQueue: h.painting }));
vi.mock("@/lib/server/lvWorklist", () => ({ getLvWorklist: h.lv }));
vi.mock("@/lib/server/floorList", () => ({ getFloorList: h.floorList, getLvFloorList: h.lvFloorList }));
vi.mock("@/lib/server/queueNotes", () => ({ getQueueNotes: h.notes }));
vi.mock("@/lib/server/returns", () => ({ getReturnsFor: h.returns }));
vi.mock("@/lib/server/worklistExtras", () => ({ getWorklistExtras: h.extras, getRunOrderLines: h.runOrder }));
vi.mock("@/lib/server/planCapacity", () => ({ getPlanCapacity: h.capacity }));
vi.mock("@/lib/server/data", () => ({ getPlanNos: h.planNos, getCurrentPlanNo: h.currentPlan }));
vi.mock("@/lib/server/shifts", () => ({ getShiftHistory: h.history }));
vi.mock("@/lib/server/productivity", () => ({ getShiftProductivity: h.productivity }));
vi.mock("@/lib/server/floor3d", () => ({ getFloor: h.floorLots }));
vi.mock("@/lib/server/floorMachines", () => ({ getFloorToday: h.floorToday }));
vi.mock("@/lib/db", () => ({ prisma: { closeoutNote: { findMany: h.closeoutNotes } } }));
vi.mock("@/lib/server/closeout", () => ({ getOpenCloseoutRows: h.openCloseout }));

import type { User } from "@prisma/client";
import { getDeptWorklistTool, getFloorMachinesTool, getFloorPiecesTool, getLvWorklistTool, getCloseoutOpenRowsTool, getPlanCapacityTool, getShiftHistoryTool } from "@/lib/server/ai/tools/floorReads";
import { checkToolInput, toolsFor } from "@/lib/server/ai/tools";
import type { ToolCtx } from "@/lib/server/ai/tools/types";

const user = (o: Partial<User> = {}) => ({ id: 7, name: "Sara", isAdmin: false, perms: "", hiddenTabs: "", ...o }) as User;
const ctxOf = (o: Partial<ToolCtx> = {}): ToolCtx => ({ user: user(), hidden: new Set(), now: new Date("2026-11-03T08:00:00Z"), todayISO: "2026-11-03", conversationId: 3, automationId: null, ...o });

const queueRow = (o: Partial<import("@/lib/domain/execution").WeldQueueRow> = {}) => ({
  planNo: 12, bom: "B1", mo: "MO/1", description: "1000 kVA", item: "TN", cutToDate: 10, weldedToDate: 4, weldedToday: 1, available: 6,
  deliveryISO: "2026-11-10", dueISO: "2026-11-09", dueQty: 6, dueTotal: 10, waitingSinceISO: "2026-10-30", ageDays: 3, orderQty: 10, ...o,
});

beforeEach(() => {
  vi.clearAllMocks();
  h.lines.length = 0;
  h.notes.mockResolvedValue({});
  h.returns.mockResolvedValue([]);
  h.extras.mockResolvedValue({ pushed: [], hidden: [], priority: [], held: [] });
  h.runOrder.mockResolvedValue([]);
  h.floorList.mockResolvedValue({ lines: [] });
  h.lvFloorList.mockResolvedValue({ lines: [] });
});

/** A Floor page's line, as its loader hands it over. */
const floorLine = (o: Record<string, unknown> = {}) => ({
  key: "B1|TN", bom: "B1", item: "TN", itemLabel: "Tank", description: "1000 · 13.8/0.4", rows: [{ mo: "MO/1" }, { mo: "MO/2" }],
  received: 10, done: 4, waiting: 6, takeBack: 4, today: 1, urgent: true, sinceISO: "2026-10-24", ageDays: 10, held: 1, finished: false, ...o,
});

describe("get_dept_worklist", () => {
  it("reads a department's queue as its screen does — oldest due first — with the admin layers, and counts a line's open notes", async () => {
    h.welding.mockResolvedValue([queueRow({ mo: "MO/2", dueISO: "2026-11-12", available: 2 }), queueRow(), queueRow({ mo: "MO/3", dueISO: "2026-11-01", available: 1 })]);
    h.notes.mockResolvedValue({ "B1|MO/1|TN": [{ status: "open" }, { status: "resolved" }] });
    h.extras.mockResolvedValue({
      pushed: [{ bom: "B9", mo: "MO/9", description: "", item: "TC", qty: 3, done: 1, orderQty: 5 }],
      hidden: [{ dept: "Welding", bom: "B8", mo: "MO/8", item: "CF" }],
      priority: [{ bom: "B7", mo: "MO/7", description: "", item: "TN", need: 4, done: 1, remaining: 3 }],
      held: [{ mo: "MO/6", bom: "B6", description: "", hold: {} }],
    });
    h.runOrder.mockResolvedValue([{ rank: 1, bom: "B1", mo: "MO/1", description: "", item: "TN", remaining: 6, batchQty: 2, batchNo: 1, appliedAtISO: "2026-11-01T00:00:00Z" }]);
    h.returns.mockResolvedValue([{ id: 1, dateISO: "2026-11-02", fromDept: "ShotBlast", bom: "B1", mo: "MO/1", item: "TN", qty: 1, reason: "porosity", status: "open" }]);
    h.floorList.mockResolvedValue({ lines: [floorLine(), floorLine({ bom: "B2", rows: [{ mo: "MO/4" }], urgent: false, held: 0, sinceISO: null, ageDays: null, waiting: 0, finished: true })] });
    const r = await getDeptWorklistTool.run({ dept: "Welding" }, ctxOf());
    expect(r.ok).toBe(true);
    const j = JSON.parse(r.text);
    // the Floor page's own lines, in the page's order, each with how long it has waited — read without the record's preview
    expect(h.floorList).toHaveBeenCalledExactlyOnceWith("Welding", "2026-11-03", { preview: false });
    expect(j.lines.rows).toEqual([
      { bom: "B1", item: "TN", name: "Tank", description: "1000 · 13.8/0.4", mos: ["MO/1", "MO/2"], fromUpstream: 10, done: 4, waiting: 6, doneToday: 1, waitingSince: "2026-10-24", waitedDays: 10, urgent: true, ordersOnHold: 1 },
      { bom: "B2", item: "TN", name: "Tank", description: "1000 · 13.8/0.4", mos: ["MO/4"], fromUpstream: 10, done: 4, waiting: 0, doneToday: 1, waitingSince: null, waitedDays: null, finished: true },
    ]);
    expect(h.welding).toHaveBeenCalledWith(new Date("2026-11-03T00:00:00.000Z"));
    // the transformers' queue, whatever line the chat is on
    expect(h.lines).toEqual(["TR"]);
    expect(r.links).toEqual([{ label: "Welding worklist", href: "/worklist/welding" }]);
    expect(j.queue.rows.map((x: { mo: string }) => x.mo)).toEqual(["MO/3", "MO/1", "MO/2"]);
    expect(j.queue.rows[1]).toMatchObject({ line: "MO/1 TN", waiting: 6, done: 4, doneToday: 1, fromUpstream: 10, due: "2026-11-09", ageDays: 3, openNotes: 1 });
    expect(j.totals).toEqual({ lines: 3, waiting: 9, overdue: 1 });
    expect(j.pushed.rows[0]).toMatchObject({ line: "MO/9 TC", pushed: 3 });
    expect(j.priority.rows[0]).toMatchObject({ line: "MO/7 TN", remaining: 3 });
    expect(j.runOrder.rows[0]).toMatchObject({ rank: 1, line: "MO/1 TN", batch: "1 × 2" });
    expect(j.returns.rows[0]).toMatchObject({ from: "ShotBlast", qty: 1, reason: "porosity" });
    expect(j.held).toEqual([{ mo: "MO/6", bom: "B6" }]);
    expect(j.hidden[0]).toMatchObject({ line: "MO/8 CF" });
    expect(h.returns).toHaveBeenCalledWith("Welding");
  });

  it("reads Painting with no returns, and is closed where the worklist is hidden", async () => {
    h.painting.mockResolvedValue([queueRow()]);
    const j = JSON.parse((await getDeptWorklistTool.run({ dept: "Painting" }, ctxOf())).text);
    expect(j).not.toHaveProperty("tanksReadyToPaint");
    expect(j.returns.rows).toEqual([]);
    expect(h.returns).not.toHaveBeenCalled();
    expect(await getDeptWorklistTool.run({ dept: "ShotBlast" }, ctxOf({ hidden: new Set(["worklist.shotblast"]) }))).toEqual({ ok: false, text: expect.stringContaining("not opened") });
    expect(checkToolInput(getDeptWorklistTool, { dept: "Cut" })).toMatchObject({ ok: false });
  });
});

describe("get_lv_worklist", () => {
  it("reads a stage's lists with each row's position, a meter box part by part", async () => {
    const state = { required: 8, punch: 8, bend: 5, paint: 2, delivered: 0 };
    const row = (o: Record<string, unknown>) => ({ key: "MO/5", mo: "MO/5", bom: "LV-1", soi: "S-5", product: "DMB", customer: null, urgent: true, part: null, partName: null, item: "PNL", rowState: state, waiting: 3, done: 5, months: ["November 2026"], ...o });
    h.lv.mockResolvedValue({
      stage: "Bending",
      rows: [row({}), row({ key: "MO/5|MB-BOX", item: "MB-BOX", part: "box", partName: "DM Box assy", waiting: 2 })],
      upstream: [row({ key: "MO/6", mo: "MO/6", waiting: 0 })],
      finished: [row({ key: "MO/7", mo: "MO/7", done: 8 })],
      unplanned: [],
      held: [row({ key: "MO/8", mo: "MO/8" })],
    });
    h.lvFloorList.mockResolvedValue({ lines: [floorLine({ bom: "LV-1", item: "PNL", itemLabel: "Panel", rows: [{ mo: "MO/5" }], urgent: false, held: 0, ageDays: 3 })] });
    const r = await getLvWorklistTool.run({ stage: "Bending" }, ctxOf());
    const j = JSON.parse(r.text);
    // a stage that records on its Floor page reads that page's lines too, with their wait; Punching has none
    expect(h.lvFloorList).toHaveBeenCalledExactlyOnceWith("Bending", "2026-11-03");
    expect(j.lines.rows[0]).toMatchObject({ bom: "LV-1", name: "Panel", mos: ["MO/5"], waiting: 6, waitedDays: 3 });
    expect(h.lines).toEqual(["LV"]);
    expect(r.links).toEqual([{ label: "LV Bending worklist", href: "/worklist/bending?line=LV" }]);
    expect(j.totals).toEqual({ rows: 2, waiting: 5, upstream: 1, finished: 1, unplanned: 0, held: 1 });
    expect(j.rows.rows[0]).toMatchObject({ key: "MO/5", urgent: true, required: 8, waiting: 3, done: 5, stages: { punched: 8, bent: 5, painted: 2, delivered: 0 } });
    expect(j.rows.rows[0].stages).not.toHaveProperty("welded");
    expect(j.rows.rows[0]).not.toHaveProperty("part");
    expect(j.rows.rows[1]).toMatchObject({ key: "MO/5|MB-BOX", part: "DM Box assy", item: "MB-BOX", waiting: 2 });
    expect(j.finished.rows[0]).toMatchObject({ mo: "MO/7", done: 8 });
    expect(j.held).toEqual([{ mo: "MO/8", bom: "LV-1" }]);
    expect(await getLvWorklistTool.run({ stage: "Punching" }, ctxOf({ hidden: new Set(["worklist.punching"]) }))).toMatchObject({ ok: false });
  });

  it("names a pressed part's press on Punching, with the punched and the pressed", async () => {
    const pressed = { required: 8, punched: 6, punch: 4, bend: 1, weld: 0, paint: 0, delivered: 0 };
    const row = (o: Record<string, unknown>) => ({ key: "MO/5|MB-BOX", step: "Punching", mo: "MO/5", bom: "MB-1", soi: null, product: "DMB", customer: null, urgent: false, part: "BOX", partName: "DM Box assy", item: "MB-BOX", rowState: pressed, waiting: 2, done: 6, months: [], ...o });
    h.lv.mockResolvedValue({ stage: "Punching", rows: [row({}), row({ key: "MO/5|MB-BOX|Pressing", step: "Pressing", waiting: 2, done: 4 })], upstream: [], finished: [], unplanned: [], held: [] });
    const j = JSON.parse((await getLvWorklistTool.run({ stage: "Punching" }, ctxOf())).text);
    // what the stage still owes, and what waits for the press, are two figures
    expect(j.totals).toMatchObject({ rows: 2, waiting: 2, waitingPress: 2 });
    expect(h.lvFloorList).not.toHaveBeenCalled();
    expect(j).not.toHaveProperty("lines");
    // what the stage still owes, and what waits for the press, are two figures
    expect(j.totals).toMatchObject({ rows: 2, waiting: 2, waitingPress: 2 });
    expect(j.rows.rows[0]).toMatchObject({ key: "MO/5|MB-BOX", waiting: 2, done: 6, stages: { punched: 6, pressed: 4, bent: 1 } });
    expect(j.rows.rows[0]).not.toHaveProperty("step");
    expect(j.rows.rows[1]).toMatchObject({ key: "MO/5|MB-BOX|Pressing", step: "Pressing", part: "DM Box assy", waiting: 2, done: 4 });
  });
});

describe("get_plan_capacity", () => {
  it("reads this week's plan's check — each stage's load with a verdict — or the plan asked for", async () => {
    h.planNos.mockResolvedValue([45, 44, 43]);
    // plan 45 is next week's, imported early: today's week is plan 44's
    h.currentPlan.mockResolvedValue(44);
    h.capacity.mockResolvedValue({
      planNo: 44, workingDays: 6, totalPcs: 120, uncoveredPcs: 4,
      stages: [{ dept: "Cut", required: 100, available: 120, load: 100 / 120 }, { dept: "Welding", required: 200, available: 150, load: 200 / 150 }, { dept: "ShotBlast", required: 92, available: 100, load: 0.92 }, { dept: "Painting", required: 50, available: null, load: null }, { dept: "Cut", required: 5, available: 0, load: Infinity }],
      pace: { elapsedWd: 2, projectedCoverage: 0.9, worstStage: { dept: "Welding", coverage: 0.7 } },
    });
    const j = JSON.parse((await getPlanCapacityTool.run({}, ctxOf())).text);
    expect(h.capacity).toHaveBeenCalledWith(44);
    expect(h.lines).toEqual(["TR"]);
    expect(j.stages).toEqual([
      { dept: "Cut", requiredH: 100, availableH: 120, load: 0.83, verdict: "within capacity" },
      { dept: "Welding", requiredH: 200, availableH: 150, load: 1.33, verdict: "over capacity" },
      { dept: "ShotBlast", requiredH: 92, availableH: 100, load: 0.92, verdict: "tight" },
      { dept: "Painting", requiredH: 50, availableH: null, load: null, verdict: "no capacity figure set" },
      { dept: "Cut", requiredH: 5, availableH: 0, load: null, verdict: "no hours — over capacity" },
    ]);
    expect(j.pace).toEqual({ elapsedWorkingDays: 2, projectedCoverage: 0.9, worstStage: { dept: "Welding", coverage: 0.7 } });
    await getPlanCapacityTool.run({ plan: 43 }, ctxOf());
    expect(h.capacity).toHaveBeenLastCalledWith(43);
    expect(await getPlanCapacityTool.run({ plan: 9 }, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("no weekly plan 9") });
    h.planNos.mockResolvedValue([]);
    expect(await getPlanCapacityTool.run({}, ctxOf())).toEqual({ ok: false, text: expect.stringContaining("no weekly plan yet") });
  });
});

describe("get_shift_history", () => {
  it("lists the recorded days of the section over the period, newest first, with the productivity table", async () => {
    h.history.mockResolvedValue([
      { dateISO: "2026-10-01", hours: 80, people: 10, day: 10, night: 0, entries: 10, stops: 0 },
      { dateISO: "2026-11-02", hours: 72.46, people: 9, day: 7, night: 2, entries: 9, stops: 1 },
      { dateISO: "2026-11-01", hours: 64, people: 8, day: 8, night: 0, legacyHours: 64 },
    ]);
    h.productivity.mockResolvedValue({ windowDates: ["2026-11-01", "2026-11-02"], rows: [{ dept: "Welding", day: null, window: { days: 2, manHours: 136.46, people: 8.5, pieces: 20, mhPerPiece: 6.823, earned: 120, efficiency: 0.879 } }] });
    const j = JSON.parse((await getShiftHistoryTool.run({ section: "line:TR", days: 7 }, ctxOf())).text);
    // the factory's day, not the server's clock
    expect(j.since).toBe("2026-10-27");
    expect(j.departments).toEqual(["Cut", "Welding", "ShotBlast", "Painting"]);
    expect(h.history).toHaveBeenCalledWith(["Cut", "Welding", "ShotBlast", "Painting"]);
    expect(h.productivity).toHaveBeenCalledWith("2026-11-03", ["Cut", "Welding", "ShotBlast", "Painting"]);
    expect(j.history.map((d: { date: string }) => d.date)).toEqual(["2026-11-02", "2026-11-01"]);
    expect(j.history[0]).toMatchObject({ manHours: 72.5, people: 9, dayShift: 7, nightShift: 2, rows: 9, stops: 1 });
    expect(j.history[1]).toMatchObject({ totalsOnly: 64 });
    expect(j.productivity.rows[0]).toEqual({ dept: "Welding", today: null, window: { days: 2, manHours: 136.5, people: 8.5, pieces: 20, mhPerPiece: 6.82, earnedH: 120, efficiencyPct: 88 } });
    expect(await getShiftHistoryTool.run({ section: "nowhere" }, ctxOf())).toMatchObject({ ok: false });
  });
});

describe("get_closeout_open_rows", () => {
  const row = (id: number, closeoutMo: string, status = "MO to be close") =>
    ({ id, line: "TR", dateISO: "2026-11-01", soi: "S-1", bom: "B1", product: "Tank", closeoutMo, qty: 2, status, source: "painting" });
  beforeEach(() => h.closeoutNotes.mockResolvedValue([]));

  it("lists the rows waiting for an MO and those still to close, with their latest note", async () => {
    h.openCloseout.mockImplementation(async (kind: string) => (kind === "needsMo" ? [row(2, "")] : [row(1, "SF01/MO/1", "Pending")]));
    h.closeoutNotes.mockResolvedValue([{ entryId: 1, text: "waiting on QC" }, { entryId: 1, text: "older" }]);
    const out = JSON.parse((await getCloseoutOpenRowsTool.run({}, ctxOf())).text);
    expect(out.toClose).toMatchObject({ count: 1, rows: [{ id: 1, closeoutMo: "SF01/MO/1", bom: "B1", date: "2026-11-01", notes: 2, lastNote: "waiting on QC" }] });
    expect(out.needsMo).toMatchObject({ count: 1, rows: [{ id: 2, closeoutMo: null, source: "painting" }] });
    expect(out.needsMo.rows[0]).not.toHaveProperty("notes");
  });

  it("reads one list alone when asked", async () => {
    h.openCloseout.mockResolvedValue([row(2, "")]);
    const out = JSON.parse((await getCloseoutOpenRowsTool.run({ kind: "needsMo" }, ctxOf())).text);
    expect(out).not.toHaveProperty("toClose");
    expect(h.openCloseout).toHaveBeenCalledTimes(1);
    expect(h.openCloseout).toHaveBeenCalledWith("needsMo");
  });
});

describe("get_floor_pieces", () => {
  const lot = (zone: string, mo: string, part: string, qty: number, over: Record<string, unknown> = {}) =>
    ({ zone, line: "TR", mo, bom: "B-1", soi: "S01-1", spec: "500 KVA", part, product: part, shape: "TN", qty, next: zone === "Welding" ? "ShotBlast" : "Dispatch", ral: "7035", urgent: false, onHold: false, sinceISO: null, ageDays: null, late: 0, nextHours: null, ...over });
  beforeEach(() => {
    h.floorLots.mockReset().mockResolvedValue({ todayISO: "2026-11-19", asOfISO: null, capacity: { Welding: 2, ShotBlast: 100 }, delivered: { TR: 36, LV: 5 }, deliveredToday: { TR: { pieces: 4, orders: 2 }, LV: { pieces: 0, orders: 0 } }, lots: [
      lot("Cut", "MO/1", "Tank", 3, { ageDays: 9, sinceISO: "2026-11-10", late: 2, next: "Welding", nextHours: 2.01 }), lot("Welding", "MO/1", "Tank", 4, { urgent: true }), lot("Welding", "MO/2", "Top Cover", 6, { onHold: true }),
      lot("Painting", "LV/9", "Panel", 5, { line: "LV", bom: "LV-1", soi: null, spec: "USS" }),
    ] });
  });

  it("gives every bay's totals and the lots standing there", async () => {
    const res = await getFloorPiecesTool.run({}, ctxOf());
    const out = JSON.parse(res.text);
    expect(out.bays.map((b: { bay: string; pieces: number; orders: number }) => [b.bay, b.pieces, b.orders])).toEqual([["Cut", 3, 1], ["Bending", 0, 0], ["Welding", 10, 2], ["ShotBlast", 0, 0], ["Painting", 5, 1]]);
    expect(out.bays[2]).toMatchObject({ name: "Welding", parts: [{ part: "Top Cover", pieces: 6 }, { part: "Tank", pieces: 4 }] });
    expect(out.lots.rows).toHaveLength(4);
    expect(out.deliveredPieces).toEqual({ transformers: 36, lvPanels: 5 });
    expect(out.deliveredToday).toEqual({ transformers: { pieces: 4, orders: 2 }, lvPanels: { pieces: 0, orders: 0 } });
    // how long a lot's oldest piece has stood in its bay, where the ledger tells
    expect(out.today).toBe("2026-11-19");
    // the work waiting for each bay, and the bay held up the most
    expect(out.bottleneck).toBe("Welding");
    // three kits wait for welding, 2.01 h each against 2 man-hours a day; the welded wait for shot blast, unpriced
    expect(out.waitingFor).toEqual({ Welding: { pieces: 3, standardHours: 6, days: 3 }, ShotBlast: { pieces: 4 } });
    expect(out.lots.rows[0]).toMatchObject({ bay: "Cut", waitedDays: 9, standingSince: "2026-11-10", piecesAWeekAndMore: 2 });
    expect(out.lots.rows[1]).not.toHaveProperty("waitedDays");
    expect(out.lots.rows[1]).toEqual({ bay: "Welding", line: "TR", mo: "MO/1", bom: "B-1", soi: "S01-1", spec: "500 KVA", part: "Tank", pieces: 4, finish: "Welded, raw steel", paint: "RAL 7035", next: "Shot Blast", urgent: true });
    expect(out.lots.rows[2]).toMatchObject({ mo: "MO/2", onHold: true });
    expect(res.links).toEqual([{ label: "3D Floor", href: "/floor" }]);
  });

  it("answers where one order stands, and one bay alone", async () => {
    const one = JSON.parse((await getFloorPiecesTool.run({ order: "mo/1" }, ctxOf())).text);
    expect(one.lots.rows.map((r: { bay: string; pieces: number }) => [r.bay, r.pieces])).toEqual([["Cut", 3], ["Welding", 4]]);
    // the queues are the whole floor's, apart from the order's own bays
    expect(one.waitingFor.Welding.pieces).toBe(3);
    expect(one.bays[0]).not.toHaveProperty("waitingForIt");
    const bay = JSON.parse((await getFloorPiecesTool.run({ bay: "Welding" }, ctxOf())).text);
    expect(bay.bays).toHaveLength(1);
    expect(bay.bays[0]).toMatchObject({ bay: "Welding", pieces: 10, orders: 2 });
    expect(bay.lots.rows.map((r: { mo: string }) => r.mo)).toEqual(["MO/1", "MO/2"]);
  });

  it("reads the floor as it stood at the end of an earlier day, and says so", async () => {
    const now = await h.floorLots();
    h.floorLots.mockResolvedValue({ ...now, todayISO: "2026-11-17", asOfISO: "2026-11-17" });
    await getFloorPiecesTool.run({ day: "2026-11-17" }, ctxOf());
    expect(h.floorLots).toHaveBeenLastCalledWith({ day: "2026-11-17" });
    const res = await getFloorPiecesTool.run({ day: "2026-11-17" }, ctxOf());
    const out = JSON.parse(res.text);
    expect([out.today, out.asOf]).toEqual(["2026-11-17", "the end of 2026-11-17"]);
    // the link under the answer opens that day's floor
    expect(res.links).toEqual([{ label: "3D Floor", href: "/floor?day=2026-11-17" }]);
  });

  it("does not answer a day the floor cannot show with today's floor", async () => {
    // the reader shows the floor now for a day it cannot show: the tool says so instead of passing it off as that day's
    const res = await getFloorPiecesTool.run({ day: "2027-01-01" }, ctxOf());
    expect(res.ok).toBe(false);
    expect(res.text).toMatch(/earlier day/);
    expect(checkToolInput(getFloorPiecesTool, { day: "Tuesday" }).ok).toBe(false);
    expect(JSON.parse((await getFloorPiecesTool.run({}, ctxOf())).text)).not.toHaveProperty("asOf");
  });

  it("takes only a bay of the floor, and is closed with the 3D Floor's screen", () => {
    expect(checkToolInput(getFloorPiecesTool, { bay: "Welding", order: "MO/1" })).toMatchObject({ ok: true });
    expect(checkToolInput(getFloorPiecesTool, { bay: "Oven" }).ok).toBe(false);
    const names = (hidden: string[]) => toolsFor(user(), { hidden: new Set(hidden), actionsPaused: true, unattended: true }).map((t) => t.name);
    expect(names([])).toContain("get_floor_pieces");
    expect(names(["floor3d"])).not.toContain("get_floor_pieces");
  });
});

describe("the floor's read tools", () => {
  it("are offered to everyone the assistant is opened to, closed with their screens", () => {
    const names = (hidden: string[]) => toolsFor(user(), { hidden: new Set(hidden), actionsPaused: true, unattended: true }).map((t) => t.name);
    expect(names([])).toEqual(expect.arrayContaining(["get_dept_worklist", "get_lv_worklist", "get_plan_capacity", "get_shift_history", "get_closeout_open_rows"]));
    expect(names(["tracker", "shifts", "closeout"])).toEqual(expect.not.arrayContaining(["get_plan_capacity", "get_shift_history", "get_closeout_open_rows"]));
    expect(names([]).filter((n) => /closeout|mtr/.test(n))).toEqual(["get_closeout_open_rows"]);
  });
});

describe("get_floor_machines", () => {
  const machine = (code: string, over: Record<string, unknown> = {}) => ({ code, name: `Machine ${code}`, dept: "Cut", center: "Cutting", zone: "Cut", state: "idle", running: [], stop: null, crew: 0, doneToday: 0, ral: null, ...over });
  const machines = [
    machine("B4-09", { state: "down", stop: { hours: 2.254, reason: "Breakdown" }, crew: 2 }),
    machine("B4-10", { state: "running", running: [{ mo: "MO/1", line: "TR", label: "MO/1" }, { mo: null, line: null, label: "3 mm MS 1250×2500" }], doneToday: 14 }),
    machine("PL-1", { dept: "Painting", zone: "Painting", state: "running", running: [{ mo: "MO/2", line: "TR", label: "MO/2" }], ral: "7035" }),
    machine("B4-07"),
  ];
  beforeEach(() => {
    h.floorToday.mockReset().mockResolvedValue({ planned: true, machines, crew: { Cut: 9, Bending: null, Welding: 12, ShotBlast: 0, Painting: 5 } });
  });

  it("says what each machine is doing now, the stopped with how long and why, and who is in", async () => {
    const hidden = new Set<string>();
    const out = JSON.parse((await getFloorMachinesTool.run({}, ctxOf({ hidden }))).text);
    // what the person sees is the reader's to decide, by the screens hidden from them
    expect(h.floorToday).toHaveBeenCalledWith(hidden);
    expect(out.planned).toBe(true);
    // a bay whose roster is not saved yet is left out, one with nobody in is said
    expect(out.peopleInToday).toEqual({ Cut: 9, Welding: 12, ShotBlast: 0, Painting: 5 });
    expect(out.machines.rows).toEqual([
      { code: "B4-09", name: "Machine B4-09", bay: "Cut", state: "down", stoppedHours: 2.25, why: "Breakdown", crew: 2 },
      { code: "B4-10", name: "Machine B4-10", bay: "Cut", state: "running", running: ["MO/1", "3 mm MS 1250×2500"], doneToday: 14 },
      { code: "PL-1", name: "Machine PL-1", bay: "Painting", state: "running", running: ["MO/2"], paint: "RAL 7035" },
      { code: "B4-07", name: "Machine B4-07", bay: "Cut", state: "idle" },
    ]);
    const bay = JSON.parse((await getFloorMachinesTool.run({ bay: "Painting" }, ctxOf())).text);
    expect(bay.machines.rows.map((m: { code: string }) => m.code)).toEqual(["PL-1"]);
    expect(bay.peopleInToday).toEqual({ Painting: 5 });
  });

  it("says no headcount where the reader gives none — a person who does not see Shifts", async () => {
    h.floorToday.mockResolvedValue({ planned: true, machines: [machine("B4-07")], crew: null });
    const out = JSON.parse((await getFloorMachinesTool.run({}, ctxOf({ hidden: new Set(["shifts"]) }))).text);
    expect(out).not.toHaveProperty("peopleInToday");
    expect(out.machines.rows).toEqual([{ code: "B4-07", name: "Machine B4-07", bay: "Cut", state: "idle" }]);
  });

  it("is closed with the 3D Floor's screen, and with the Machines worklist's", () => {
    expect(getFloorMachinesTool.tabs).toEqual(["floor3d", "worklist.machines"]);
    expect(checkToolInput(getFloorMachinesTool, { bay: "Oven" }).ok).toBe(false);
  });
});
