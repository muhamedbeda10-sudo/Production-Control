import { describe, expect, it } from "vitest";
import { FLOOR_RECORD_DEPTS, TRACKER_RECORD_DEPT, floorOnlyRefusal, floorRecordedWords, isFloorRecordDept } from "./constants";
import { fabAsks, floorFabLines, floorItemTotals, floorItemsTotal, floorLineMatches, floorLines, floorLvLines, floorSpreadWords, floorTyped, floorWait, floorWaitTone, type FloorLvOrder, type FloorOrder } from "./floorList";
import type { WeeklyPlanCell, WeeklyPlanDay } from "./weeklyPlanView";
import { lvLedgerKeys } from "./meterBox";
import type { LvState } from "./lv";

/** A transformer order with one component's stage totals. */
function order(mo: string, bom: string, tn: Partial<{ cut: number; weld: number; shp: number; paint: number; delivered: number; osp: number; needed: boolean }>, over: Partial<FloorOrder> = {}): FloorOrder {
  return {
    mo, bom, description: "1000 · 13.8/0.4", urgent: false, onHold: false, required: 10,
    items: { TN: { cut: 0, weld: 0, shp: 0, paint: 0, delivered: 0, osp: 0, needed: true, ...tn } },
    ...over,
  };
}

describe("which screen records which department", () => {
  it("lists the departments after the first by what the one before handed over — the first by the plan", () => {
    expect(TRACKER_RECORD_DEPT).toBe("Cut");
    expect(FLOOR_RECORD_DEPTS).toEqual(["Welding", "ShotBlast", "Painting"]);
    expect(isFloorRecordDept("Cut")).toBe(false);
    expect(isFloorRecordDept("Delivered")).toBe(false);
    for (const d of FLOOR_RECORD_DEPTS) expect(isFloorRecordDept(d)).toBe(true);
  });

  it("says on which Floor page every stage is recorded — the Plan Tracker only reads", () => {
    expect(floorOnlyRefusal("Welding")).toBe("Welding is recorded on the Floor (Floor → Welding) — the Plan Tracker only reads.");
    expect(floorOnlyRefusal("Cut")).toBe("Fabrication is recorded on the Floor (Floor → Fabrication) — the Plan Tracker only reads.");
    expect(floorOnlyRefusal("Delivered")).toBe("Delivered is recorded on the Floor (Floor → Delivered) — the Plan Tracker only reads.");
    expect(floorRecordedWords("ShotBlast")).toBe("recorded on Floor → Shot Blast");
  });
});

describe("floorLines — a transformer department's lines", () => {
  it("lists what the department before handed over and this one has not done, a BOM's component over its orders", () => {
    const lines = floorLines([
      order("MO-1", "B", { cut: 5, weld: 2 }),
      order("MO-2", "B", { cut: 3 }),
      order("MO-3", "B", {}), // nothing cut yet: not in the line
    ], "Welding");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ key: "B|TN", bom: "B", item: "TN", itemLabel: "Tank", description: "1000 · 13.8/0.4", received: 8, done: 2, waiting: 6, takeBack: 2, held: 0 });
    expect(lines[0].rows.map((r) => [r.mo, r.received, r.done, r.waiting])).toEqual([["MO-1", 5, 2, 3], ["MO-2", 3, 0, 3]]);
  });

  it("a line Fabrication finished goes down to Welding, what Welding finished to Shot Blast, then to Painting", () => {
    const o = [order("MO-1", "B", { cut: 6, weld: 4, shp: 3, paint: 1 })];
    expect(floorLines(o, "Welding")[0]).toMatchObject({ received: 6, done: 4, waiting: 2, takeBack: 1 });
    expect(floorLines(o, "ShotBlast")[0]).toMatchObject({ received: 4, done: 3, waiting: 1, takeBack: 2 });
    expect(floorLines(o, "Painting")[0]).toMatchObject({ received: 3, done: 1, waiting: 2, takeBack: 1 });
  });

  it("a line with nothing waiting stays on the day's list while something was recorded on it today", () => {
    const today = floorLines([order("MO-1", "B", { cut: 5, weld: 5 })], "Welding", () => ({ today: 2 }));
    expect(today).toHaveLength(1);
    expect(today[0]).toMatchObject({ waiting: 0, takeBack: 5, today: 2, finished: false });
  });

  it("a line typed on earlier today stays for the day, though the shift its figure counts on has closed", () => {
    // typed at 08:56 for the night shift: off `today` from 10:00 on, still on the list
    const [line] = floorLines([order("MO-1", "B", { cut: 5, weld: 5 })], "Welding", () => ({ today: 0, typed: 5 }));
    expect(line).toMatchObject({ waiting: 0, today: 0, typed: 5, finished: false });
    expect(floorLineMatches(line, { today: true })).toBe(true);
    // the next department took all of it: the line stays in sight for the day all the same
    expect(floorLines([order("MO-1", "B", { cut: 5, weld: 5, shp: 5 })], "Welding", () => ({ typed: 5 }))).toHaveLength(1);
    expect(floorLines([order("MO-1", "B", { cut: 5, weld: 5, shp: 5 })], "Welding")).toEqual([]);
  });

  it("keeps a finished line — after the day's — only while the next department has not taken all of it, so an earlier day's figure can be taken back", () => {
    const lines = floorLines([
      order("MO-1", "B1", { cut: 5, weld: 5, shp: 2 }), // welded in full, 3 not shot blasted yet
      order("MO-2", "B2", { cut: 5, weld: 5, shp: 5 }), // all of it taken on: gone
      order("MO-3", "B3", { cut: 4, weld: 1 }),
    ], "Welding");
    expect(lines.map((l) => [l.bom, l.finished, l.waiting, l.takeBack])).toEqual([["B3", false, 3, 1], ["B1", true, 0, 3]]);
  });

  it("an order on hold stays in its line and takes nothing; a line whose only waiting pieces are on hold is not listed", () => {
    const lines = floorLines([order("MO-1", "B", { cut: 5 }, { onHold: true }), order("MO-2", "B", { cut: 3, weld: 1 })], "Welding");
    expect(lines[0]).toMatchObject({ waiting: 2, takeBack: 1, held: 1 });
    expect(lines[0].rows[0]).toMatchObject({ mo: "MO-1", onHold: true, waiting: 0, takeBack: 0 });
    expect(floorLines([order("MO-1", "B", { cut: 5 }, { onHold: true })], "Welding")).toEqual([]);
  });

  it("never paints the core frame — shot blast is its last stage — and skips a component the order does not need", () => {
    const cf = (shp: number): FloorOrder => ({ ...order("MO-1", "B", { needed: false }), items: { CF: { cut: 4, weld: 4, shp, paint: 0, delivered: 0, osp: 0, needed: true }, TN: { cut: 4, weld: 4, shp: 4, paint: 0, delivered: 0, osp: 0, needed: false } } });
    expect(floorLines([cf(1)], "ShotBlast").map((l) => l.key)).toEqual(["B|CF"]);
    expect(floorLines([cf(1)], "Painting")).toEqual([]);
  });

  it("puts the longest wait first, a wait not known last, the urgent ahead among them, else the order given", () => {
    const o = [
      order("MO-1", "B1", { cut: 1 }),
      order("MO-2", "B2", { cut: 1 }, { urgent: true }),
      order("MO-3", "B3", { cut: 1 }),
      order("MO-4", "B4", { cut: 1 }),
    ];
    const waits: Record<string, number> = { "MO-3": 2, "MO-4": 9 };
    const lines = floorLines(o, "Welding", (mo) => (waits[mo] === undefined ? {} : { sinceISO: "2026-11-09", ageDays: waits[mo] }));
    expect(lines.map((l) => l.bom)).toEqual(["B4", "B3", "B2", "B1"]);
    expect(lines[0]).toMatchObject({ sinceISO: "2026-11-09", ageDays: 9 });
    expect(lines[2].urgent).toBe(true);
  });
});

describe("Fabrication's lines — what the weekly plans ask of it by today", () => {
  const cell = (mos: string[], req: number, cut: number, over: Partial<WeeklyPlanCell> = {}): WeeklyPlanCell => ({ req, na: 0, osp: 0, over: 0, cut, weld: 0, shb: 0, finish: 0, delivered: 0, mos, ...over });
  const day = (iso: string, rows: WeeklyPlanDay["rows"]): WeeklyPlanDay => ({ iso, label: iso, isToday: false, isPast: false, req: 0, covered: 0, items: ["TN"], rows });
  const row = (items: WeeklyPlanDay["rows"][number]["items"], orders?: WeeklyPlanDay["rows"][number]["orders"]): WeeklyPlanDay["rows"][number] => ({ bom: "B", soi: null, description: null, urgent: false, mos: [], req: 0, items, orders });
  const TODAY = "2026-11-19";

  it("a promise is Fabrication's the lead days before its delivery day: due today, backlog once that day has passed, left out before it", () => {
    const weeks = [[
      day("2026-11-20", [row({ TN: cell(["MO-1"], 5, 2) })]), // due 16 Nov: backlog
      day("2026-11-23", [row({ TN: cell(["MO-2"], 4, 0) })]), // due 19 Nov: today's plan
      day("2026-11-24", [row({ TN: cell(["MO-3"], 6, 0) })]), // due 20 Nov: not yet
    ]];
    const asks = fabAsks(weeks, TODAY, 4);
    expect([...asks]).toEqual([["MO-1|TN", { need: 3, dueISO: "2026-11-16" }], ["MO-2|TN", { need: 4, dueISO: "2026-11-19" }]]);
    // a shorter lead: only tomorrow's delivery is due, today; with none, nothing is due before its delivery day
    expect([...fabAsks(weeks, TODAY, 1)]).toEqual([["MO-1|TN", { need: 3, dueISO: TODAY }]]);
    expect([...fabAsks(weeks, TODAY, 0)]).toEqual([]);
  });

  it("adds an order's promises over the days and the plans, under its oldest day; counts what is owed only, on the order that records it", () => {
    const weeks = [
      [day("2026-11-10", [row({ TN: cell(["MO-1"], 4, 1) })])],
      [day("2026-11-21", [
        row({ TN: cell(["MO-1"], 3, 0) }),
        // 2 of the 6 are N/A and 1 was promised earlier this plan: 3 owed, 3 cut — nothing asked
        row({ TC: cell(["MO-1"], 6, 3, { na: 2, over: 1 }) }),
        // a project on several orders records on each order's own row, never on the project's
        row({ CF: cell(["MO-4", "MO-5"], 8, 0) }, [{ mo: "MO-4", urgent: false, req: 5, items: { CF: cell(["MO-4"], 5, 1) } }, { mo: "MO-5", urgent: false, req: 3, items: { CF: cell([], 3, 0) } }]),
      ])],
    ];
    expect(Object.fromEntries(fabAsks(weeks, TODAY, 4))).toEqual({ "MO-1|TN": { need: 6, dueISO: "2026-11-06" }, "MO-4|CF": { need: 4, dueISO: "2026-11-17" } });
  });

  it("lists a BOM's component in three tables — due today, the backlog, and what no plan asks by today — with the order's quantity, what is cut, what is still to cut and how late it is", () => {
    const orders = [order("MO-1", "B", { cut: 2, weld: 1 }), order("MO-2", "B", {}), order("MO-3", "B", { cut: 4 })];
    const asks = new Map([["MO-1|TN", { need: 3, dueISO: "2026-11-16" }], ["MO-2|TN", { need: 4, dueISO: TODAY }]]);
    const lines = floorFabLines(orders, asks, TODAY);
    const by = Object.fromEntries(lines.map((l) => [l.section, l])) as Record<string, (typeof lines)[number]>;
    expect(lines.map((l) => l.section).sort()).toEqual(["backlog", "other", "today"]);
    expect(by.today).toMatchObject({ key: "B|TN", received: 10, done: 0, waiting: 4, sinceISO: TODAY, ageDays: 0, finished: false });
    expect(by.backlog).toMatchObject({ key: "B|TN|backlog", received: 10, done: 2, waiting: 3, takeBack: 1, sinceISO: "2026-11-16", ageDays: 3 });
    // the order's room rides beside what is due, for the spread
    expect(by.backlog.rows.map((r) => [r.mo, r.room])).toEqual([["MO-1", 8]]);
    // MO-3 is asked nothing by today: what is left of it, to cut ahead of its plan, with no promise to be late on
    expect(by.other).toMatchObject({ key: "B|TN|other", received: 10, done: 4, waiting: 6, sinceISO: null, ageDays: null });
  });

  it("never asks for more than the order still needs, leaves the outsourced share out, and drops a component the order does not need", () => {
    const asks = new Map([["MO-1|TN", { need: 9, dueISO: TODAY }], ["MO-2|TN", { need: 5, dueISO: TODAY }], ["MO-3|TN", { need: 5, dueISO: TODAY }]]);
    const lines = floorFabLines([order("MO-1", "B1", { cut: 7 }), order("MO-2", "B2", { osp: 8 }), order("MO-3", "B3", { needed: false })], asks, TODAY);
    expect(lines.map((l) => [l.bom, l.received, l.waiting])).toEqual([["B1", 10, 3], ["B2", 2, 2]]);
    // an order with no quantity is bounded by the plan alone, and its room has no end
    const [open] = floorFabLines([order("MO-1", "B1", { cut: 3 }, { required: 0 })], asks, TODAY);
    expect(open.rows[0]).toMatchObject({ received: 12, done: 3, waiting: 9, room: Number.POSITIVE_INFINITY });
    // a plan that asks again for pieces already cut lists nothing
    expect(floorFabLines([order("MO-1", "B1", { cut: 10 })], asks, TODAY)).toEqual([]);
  });

  it("keeps an order on hold in its line, taking nothing, and a line recorded on today to be corrected", () => {
    const asks = new Map([["MO-1|TN", { need: 3, dueISO: TODAY }], ["MO-2|TN", { need: 2, dueISO: TODAY }]]);
    const lines = floorFabLines([order("MO-1", "B", {}, { onHold: true }), order("MO-2", "B", {})], asks, TODAY);
    expect(lines[0]).toMatchObject({ section: "today", waiting: 2, held: 1, ageDays: 0 });
    expect(lines[0].rows.map((r) => [r.mo, r.waiting, r.takeBack, r.ageDays])).toEqual([["MO-1", 0, 0, null], ["MO-2", 2, 0, 0]]);
    expect(floorFabLines([order("MO-1", "B", {}, { onHold: true })], asks, TODAY)).toEqual([]);
    // all of the order is cut, some of it today: the line stays for the day
    const done = floorFabLines([order("MO-1", "B", { cut: 10 })], new Map(), TODAY, () => 4);
    expect(done[0]).toMatchObject({ section: "other", waiting: 0, today: 4, takeBack: 10, finished: false });
    // cut this morning for the night shift, whose window has closed: it stays for the day too
    const typed = floorFabLines([order("MO-1", "B", { cut: 10 })], new Map(), TODAY, () => 0, () => 4);
    expect(typed[0]).toMatchObject({ waiting: 0, today: 0, typed: 4, finished: false });
  });

  it("puts the latest first, and spreads a merged line's figure by the orders' room, the weekly plans' needs first", () => {
    const asks = new Map([["MO-1|TN", { need: 1, dueISO: TODAY }], ["MO-2|TN", { need: 2, dueISO: "2026-11-10" }], ["MO-3|TN", { need: 2, dueISO: TODAY }]]);
    const lines = floorFabLines([order("MO-1", "B1", {}), order("MO-2", "B2", {}), order("PF/MO/7", "B3", {}), order("PF/MO/8", "B3", {})], new Map([...asks, ["PF/MO/7|TN", { need: 2, dueISO: TODAY }], ["PF/MO/8|TN", { need: 1, dueISO: TODAY }]]), TODAY);
    expect(lines.map((l) => l.bom)).toEqual(["B2", "B1", "B3"]);
    // the plan asks 6 of MO/7 over the week (2 of them by today): the figure lands where the Plan Tracker would put it
    expect(floorSpreadWords(lines[2], 3, [{ "PF/MO/7|TN": 6, "PF/MO/8|TN": 1 }])).toBe("7 +3");
    expect(floorSpreadWords(lines[2], 3, [{ "PF/MO/7|TN": 2, "PF/MO/8|TN": 1 }])).toBe("7 +2 · 8 +1");
  });

  it("refuses more than what is due by today on a scheduled line — cut ahead of the plan is the Not scheduled table's", () => {
    expect(floorTyped("", { waiting: 4, takeBack: 0 }, "pieces", true)).toEqual({ ok: false, error: "Type the pieces done (up to 4), then ✓." });
    expect(floorTyped("5", { waiting: 4, takeBack: 0 }, "pieces", true)).toEqual({ ok: false, error: "Only 4 are due here by today — pieces cut ahead of the weekly plan are recorded in the Not scheduled table." });
    expect(floorTyped("1", { waiting: 0, takeBack: 3 }, "pieces", true)).toEqual({ ok: false, error: "Nothing is due here by today — pieces cut ahead of the weekly plan are recorded in the Not scheduled table." });
    expect(floorTyped("", { waiting: 0, takeBack: 3 }, "pieces", true)).toEqual({ ok: false, error: "Nothing is due here — type a minus to take pieces back." });
    expect(floorTyped("-2", { waiting: 0, takeBack: 3 }, "pieces", true)).toEqual({ ok: true, delta: -2 });
  });
});

describe("floorWait — since when the oldest piece waiting stands here", () => {
  const handed = [{ d: 105, qty: 3 }, { d: 100, qty: 4 }, { d: 110, qty: 2 }];
  it("uses the handed pieces up oldest first by what was done here", () => {
    expect(floorWait(handed, 0, 112)).toEqual({ sinceISO: "1970-04-11", ageDays: 12 });
    expect(floorWait(handed, 3, 112)).toMatchObject({ ageDays: 12 }); // one of the first 4 still waits
    expect(floorWait(handed, 4, 112)).toMatchObject({ ageDays: 7 });
    expect(floorWait(handed, 8, 112)).toMatchObject({ ageDays: 2 });
    expect(floorWait(handed, 8, 110)).toMatchObject({ ageDays: 0 }); // handed over today
  });
  it("is null once everything handed over is done, or nothing dated was handed over", () => {
    expect(floorWait(handed, 9, 112)).toBeNull();
    expect(floorWait([], 0, 112)).toBeNull();
  });
  it("takes what the department before took back off its latest records up to that day — the longer wait is never hidden", () => {
    // 4 back on day 111: day 110's 2, then 2 of day 105's 3 — the first 4 still wait since day 100
    expect(floorWait([...handed, { d: 111, qty: -4 }], 0, 112)).toMatchObject({ ageDays: 12 });
    expect(floorWait([...handed, { d: 111, qty: -4 }], 4, 112)).toMatchObject({ ageDays: 7 });
    expect(floorWait([...handed, { d: 111, qty: -4 }], 5, 112)).toBeNull();
    // a minus on day 102 cannot be of a later record: it comes off day 100's
    expect(floorWait([...handed, { d: 102, qty: -4 }], 0, 112)).toMatchObject({ ageDays: 7 });
    // one dated before every record still counts
    expect(floorWait([{ d: 100, qty: 4 }, { d: 99, qty: -1 }], 3, 112)).toBeNull();
  });
  it("a row shows its wait only while something waits on it; the line shows its longest", () => {
    const lines = floorLines(
      [order("MO-1", "B", { cut: 5, weld: 5 }), order("MO-2", "B", { cut: 3 }), order("MO-3", "B", { cut: 2 })],
      "Welding",
      (mo) => ({ sinceISO: mo === "MO-3" ? "2026-11-10" : "2026-11-01", ageDays: mo === "MO-3" ? 8 : 17 }),
    );
    expect(lines[0].rows.map((r) => r.ageDays)).toEqual([null, 17, 8]);
    expect(lines[0]).toMatchObject({ sinceISO: "2026-11-01", ageDays: 17 });
  });
  it("marks three days and more, and a week and more stands out", () => {
    expect([null, 0, 2, 3, 6, 7, 40].map(floorWaitTone)).toEqual([null, null, null, "warn", "warn", "bad", "bad"]);
  });
});

describe("floorLineMatches — the bar's filters", () => {
  const [tank] = floorLines(
    [order("PF01/MO/1", "B-77", { cut: 5 }, { urgent: true }), order("PF01/MO/2", "B-77", { cut: 3, weld: 3 }, { onHold: true })],
    "Welding",
    (mo) => (mo === "PF01/MO/1" ? { today: 0, sinceISO: "2026-11-11", ageDays: 7 } : { today: 2 }),
  );
  it("passes a line with no filter on, and narrows by each one that is", () => {
    expect(floorLineMatches(tank, {})).toBe(true);
    expect(floorLineMatches(tank, { part: "Tank", description: "1000 · 13.8/0.4", minWait: 7, urgent: true, held: true, today: true })).toBe(true);
    expect(floorLineMatches(tank, { part: "Top Cover" })).toBe(false);
    expect(floorLineMatches(tank, { description: "500 · 33/0.4" })).toBe(false);
    expect(floorLineMatches(tank, { minWait: 14 })).toBe(false);
  });
  it("searches the BOM, an MO, the component and the rating", () => {
    for (const q of ["b-77", "mo/2", "tank", " 13.8 "]) expect(floorLineMatches(tank, { q })).toBe(true);
    expect(floorLineMatches(tank, { q: "B-78" })).toBe(false);
  });
  it("a line that is not urgent, has nothing on hold, nothing today or a wait not known fails those filters", () => {
    const [plain] = floorLines([order("MO-9", "B", { cut: 2 })], "Welding");
    expect(floorLineMatches(plain, { urgent: true })).toBe(false);
    expect(floorLineMatches(plain, { held: true })).toBe(false);
    expect(floorLineMatches(plain, { today: true })).toBe(false);
    expect(floorLineMatches(plain, { minWait: 1 })).toBe(false);
  });
});

describe("floorItemTotals — a card per component over the list", () => {
  const both = (mo: string, bom: string, tn: number, cf: number, over: Partial<FloorOrder> = {}): FloorOrder => ({
    ...order(mo, bom, { cut: tn }, over),
    items: {
      TN: { cut: tn, weld: 0, shp: 0, paint: 0, delivered: 0, osp: 0, needed: true },
      CF: { cut: cf, weld: 0, shp: 0, paint: 0, delivered: 0, osp: 0, needed: true },
    },
  });
  const lines = floorLines(
    [both("MO-1", "B-1", 5, 4), both("MO-2", "B-2", 3, 0, { urgent: true })],
    "Welding",
    (mo, item) => (mo !== "MO-1" ? {} : item === "CF" ? { today: 1, sinceISO: "2026-11-10", ageDays: 9 } : { sinceISO: "2026-11-16", ageDays: 3 }),
  );
  it("adds up each component's lines, in the components' own order (the Plan Tracker's) — whatever order the lines stand in", () => {
    // the longest wait is on top of the list: the core frame's line comes first there
    expect(lines.map((l) => l.item)).toEqual(["CF", "TN", "TN"]);
    expect(floorItemTotals([...lines].reverse())).toEqual([
      { part: "Core Frame", item: "CF", lines: 1, waiting: 4, ageDays: 9 },
      { part: "Tank", item: "TN", lines: 2, waiting: 8, ageDays: 3 },
    ]);
  });
  it("counts the lines the other filters leave, and keeps the card of a component they leave none of", () => {
    const urgent = lines.filter((l) => floorLineMatches(l, { urgent: true }));
    expect(floorItemTotals(lines, urgent)).toEqual([
      { part: "Core Frame", item: "CF", lines: 0, waiting: 0, ageDays: null },
      { part: "Tank", item: "TN", lines: 1, waiting: 3, ageDays: null },
    ]);
  });
  it("adds the cards up for the one over all of them — a wait not known never hides one that is", () => {
    expect(floorItemsTotal(floorItemTotals(lines))).toEqual({ lines: 3, waiting: 12, ageDays: 9 });
    expect(floorItemsTotal([])).toEqual({ lines: 0, waiting: 0, ageDays: null });
  });
  it("a panel's parts stand by name", () => {
    const part = (itemLabel: string) => ({ ...lines[0], item: "X", itemLabel });
    expect(floorItemTotals([part("Skid"), part("Hinge cover ×3"), part("Box assy")]).map((t) => t.part)).toEqual(["Box assy", "Hinge cover ×3", "Skid"]);
  });
});

describe("floorLvLines — a panel stage's lines", () => {
  const state = (s: Partial<LvState>): LvState => ({ required: 10, punch: 0, bend: 0, paint: 0, delivered: 0, ...s });
  const panel = (mo: string, s: Partial<LvState>, over: Partial<FloorLvOrder> = {}): FloorLvOrder => ({ mo, bom: "FG-1", description: "USS · SEC", urgent: false, onHold: false, state: state(s), kind: null, parts: null, ...over });

  it("what punching finished goes down to Bending, what bending finished to Painting — a panel is not welded", () => {
    const o = [panel("P-1", { punch: 8, bend: 5, paint: 2 })];
    expect(floorLvLines(o, "Bending")[0]).toMatchObject({ key: "P-1|PNL", bom: "FG-1", item: "PNL", itemLabel: "Panel", received: 8, done: 5, waiting: 3, takeBack: 3 });
    expect(floorLvLines(o, "Painting")[0]).toMatchObject({ received: 5, done: 2, waiting: 3, takeBack: 2 });
    expect(floorLvLines([panel("P-2", { punch: 0 })], "Bending")).toEqual([]);
  });

  it("lists an order made part by part once per part; a part pressed after its punch is bent only once pressed", () => {
    const box = panel("M-1", { punch: 4 }, {
      kind: "D",
      parts: [
        { part: "BOX", item: "MB-BOX", state: state({ punched: 7, punch: 4, bend: 1 }) },
        { part: "DOOR", item: "MB-DOOR", state: state({ punch: 6, bend: 6 }) },
      ],
    });
    const lines = floorLvLines([box], "Bending");
    // the doors are bent in full and not painted yet: kept after the day's line, as finished
    expect(lines.map((l) => [l.key, l.itemLabel, l.received, l.waiting, l.finished])).toEqual([["M-1|MB-BOX", "DM Box assy", 4, 3, false], ["M-1|MB-DOOR", "Main doors", 6, 0, true]]);
    expect(floorLvLines([box], "Painting").map((l) => [l.item, l.waiting])).toEqual([["MB-BOX", 1], ["MB-DOOR", 6]]);
  });

  it("lists on Punching what the plan asks, and a pressed part's press as a line of its own beside its punch", () => {
    const box = panel("M-1", { punch: 4 }, {
      kind: "D",
      parts: [
        { part: "BOX", item: "MB-BOX", state: state({ punched: 7, punch: 4 }) },
        { part: "DOOR", item: "MB-DOOR", state: state({ punch: 6 }) },
      ],
    });
    const asked: string[] = [];
    const lines = floorLvLines([box, panel("P-1", { punch: 3 })], "Punching", (mo, item, _s, step) => (asked.push(`${mo}|${item}|${step}`), {}));
    const byKey = Object.fromEntries(lines.map((l) => [l.key, l]));
    // the punch takes the order's quantity; the press takes what is punched
    expect(byKey["M-1|MB-BOX"]).toMatchObject({ itemLabel: "DM Box assy", received: 10, done: 7, waiting: 3 });
    expect(byKey["M-1|MB-BOX"]).not.toHaveProperty("step");
    expect(byKey["M-1|MB-BOX|Pressing"]).toMatchObject({ item: "MB-BOX", itemLabel: "DM Box assy · Pressing", step: "Pressing", received: 7, done: 4, waiting: 3 });
    // a part that is not pressed has its punch alone
    expect(byKey["M-1|MB-DOOR"]).toMatchObject({ received: 10, done: 6, waiting: 4 });
    expect(byKey["M-1|MB-DOOR|Pressing"]).toBeUndefined();
    expect(byKey["P-1|PNL"]).toMatchObject({ received: 10, done: 3, waiting: 7 });
    expect(asked).toEqual(expect.arrayContaining(["M-1|MB-BOX|Punching", "M-1|MB-BOX|Pressing", "M-1|MB-DOOR|Punching", "P-1|PNL|Punching"]));
  });

  it("asks for a unit's wait with its own position, and reads a step off the box's records and the part's", () => {
    const seen: string[] = [];
    const box = panel("M-1", { punch: 4 }, { kind: "D", parts: [{ part: "BOX", item: "MB-BOX", state: state({ punched: 7, punch: 4, bend: 1 }) }] });
    const [line] = floorLvLines([box], "Bending", (mo, item, s) => { seen.push(`${mo}|${item}|${s.punched}`); return { sinceISO: "2026-11-15", ageDays: 3 }; });
    expect(seen).toEqual(["M-1|MB-BOX|7"]);
    expect(line).toMatchObject({ sinceISO: "2026-11-15", ageDays: 3 });
    expect(lvLedgerKeys("PNL", "Bending")).toEqual([["PNL", "Bending", 1]]);
    expect(lvLedgerKeys("MB-BOX", "Bending")).toEqual([["PNL", "Bending", 1], ["MB-BOX", "Bending", 1]]);
    expect(lvLedgerKeys("MB-BOX", "Pressing")).toEqual([["PNL", "Punching", 1], ["MB-BOX", "Pressing", 1]]);
    // a whole-box record is three hinge covers and two door glass holders a box
    expect(lvLedgerKeys("MB-HNG", "Bending")).toEqual([["PNL", "Bending", 3], ["MB-HNG", "Bending", 1]]);
    expect(lvLedgerKeys("MB-GLS", "Painting")).toEqual([["PNL", "Painting", 2], ["MB-GLS", "Painting", 1]]);
  });

  it("an order on hold takes nothing, and a line recorded today stays to be corrected", () => {
    expect(floorLvLines([panel("P-1", { punch: 8 }, { onHold: true })], "Bending")).toEqual([]);
    const today = floorLvLines([panel("P-1", { punch: 8, bend: 8 })], "Bending", () => ({ today: 8 }));
    expect(today[0]).toMatchObject({ waiting: 0, takeBack: 8, today: 8, finished: false });
    const typed = floorLvLines([panel("P-1", { punch: 8, bend: 8 })], "Bending", () => ({ typed: 8 }));
    expect(typed[0]).toMatchObject({ waiting: 0, today: 0, typed: 8, finished: false });
    // finished and not painted yet: kept, off the day's list
    expect(floorLvLines([panel("P-1", { punch: 8, bend: 8, paint: 3 })], "Bending").map((l) => [l.finished, l.takeBack])).toEqual([[true, 5]]);
  });
});

describe("floorTyped — the figure typed on a line", () => {
  const at = { waiting: 6, takeBack: 2 };
  it("a blank box records nothing — the pieces are always typed", () => {
    expect(floorTyped("  ", at)).toEqual({ ok: false, error: "Type the pieces done (up to 6), then ✓." });
    expect(floorTyped("", at, "panels")).toEqual({ ok: false, error: "Type the panels done (up to 6), then ✓." });
    expect(floorTyped("", { waiting: 0, takeBack: 2 })).toEqual({ ok: false, error: "Nothing waits here — type a minus to take pieces back." });
  });
  it("takes the pieces done, up to what waits, and a minus up to what the next department has not taken", () => {
    expect(floorTyped("4", at)).toEqual({ ok: true, delta: 4 });
    expect(floorTyped("-2", at)).toEqual({ ok: true, delta: -2 });
    expect(floorTyped("7", at)).toEqual({ ok: false, error: "Only 6 wait here — the department before has handed over no more." });
    expect(floorTyped("-3", at)).toEqual({ ok: false, error: "Only 2 can be taken back — the rest already went on to the next department." });
    expect(floorTyped("1", { waiting: 0, takeBack: 0 }).ok).toBe(false);
    expect(floorTyped("-1", { waiting: 3, takeBack: 0 })).toEqual({ ok: false, error: "Nothing can be taken back — it already went on to the next department." });
  });
  it("refuses zero, a fraction and anything that is not a number, in the line's own unit", () => {
    for (const raw of ["0", "1.5", "abc"]) expect(floorTyped(raw, at, "panels")).toEqual({ ok: false, error: "Enter a whole number of panels — a minus takes back panels recorded by mistake." });
  });
});

describe("floorSpreadWords — which orders a merged line's figure lands on", () => {
  const line = floorLines([order("PF01/MO/1", "B", { cut: 5, weld: 2 }), order("PF01/MO/2", "B", { cut: 3, weld: 1 })], "Welding")[0];
  it("fills the orders in the fill order, each to its room before the next; a minus comes off the last first", () => {
    expect(floorSpreadWords(line, 4)).toBe("1 +3 · 2 +1");
    expect(floorSpreadWords(line, -2)).toBe("2 −1 · 1 −1");
  });
  it("fills what the weekly plans still ask of each order first", () => {
    expect(floorSpreadWords(line, 2, [{ "PF01/MO/2|TN": 2 }])).toBe("2 +2");
    expect(floorSpreadWords(line, 3, [{ "PF01/MO/2|TN": 2 }])).toBe("1 +1 · 2 +2");
  });
  it("says nothing on a line of one order", () => {
    expect(floorSpreadWords(floorLines([order("MO-1", "B", { cut: 5 })], "Welding")[0], 3)).toBe("");
  });
});
