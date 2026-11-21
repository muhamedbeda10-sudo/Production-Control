import { describe, it, expect, vi, beforeEach } from "vitest";

// ---- the Floor pages' lines, read off the ledger ------------------------------
// The I/O boundary is stubbed: the orders (in the fill order), the ledger's
// dated rows and the weekly plans. The assertions are about the figures a
// line carries — the same the recording action measures a typed total from —
// and how long its oldest piece has waited.

const h = vi.hoisted(() => ({
  prisma: { handoverEntry: { groupBy: vi.fn(), findMany: vi.fn() } },
  orders: vi.fn(),
  ledger: vi.fn(),
  weeks: vi.fn(),
  lvTracker: vi.fn(),
  // the day and shift a record made now lands on — stubbed, so no test depends on the hour it runs at
  slot: vi.fn(),
  settings: vi.fn(),
  lines: [] as string[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/loads", () => ({ loadMasterOrdersOf: h.orders, loadAllHandoverOf: h.ledger }));
vi.mock("@/lib/server/weeklyPlanTracker", () => ({ getWeekPlansAsking: h.weeks }));
vi.mock("@/lib/server/lvTracker", () => ({ getLvTracker: h.lvTracker }));
vi.mock("@/lib/server/recordingSlot", () => ({ getRecordingSlot: h.slot }));
vi.mock("@/lib/server/data", () => ({ getSettings: h.settings }));
vi.mock("@/lib/server/line", () => ({
  withLine: (line: string, fn: () => unknown) => { h.lines.push(line); return fn(); },
  ledgerItemWhere: (line: string) => ({ item: line === "LV" ? { in: ["PNL"] } : { notIn: ["PNL"] } }),
}));

import { getFabFloorList, getFloorList, getLvFloorList } from "@/lib/server/floorList";

const slotOf = (dayISO: string, shift: string) => ({ dayISO, shift, date: new Date(`${dayISO}T00:00:00.000Z`) });

const order = (mo: string, over: Record<string, unknown> = {}) => ({
  mo, bom: "B-1", line: "TR", status: "open", planQty: 10, kva: "1000", rating: "13.8/0.4", urgent: false, priority: false, holdAt: null,
  excludedItems: null, includedItems: null, ospCF: 0, ospTC: 0, ospTN: 0, ospCB: 0, ...over,
});
/** A ledger row as the request's cached ledger hands it over. */
const row = (mo: string, dept: string, item: string, qty: number, dateISO = "2026-11-10") => ({ planNo: 0, bom: "B-1", mo, dept, item, qty, date: new Date(`${dateISO}T00:00:00.000Z`) });

beforeEach(() => {
  vi.clearAllMocks();
  h.lines.length = 0;
  h.orders.mockResolvedValue([order("MO-1"), order("MO-2"), order("MO-9", { status: "closed" })]);
  h.weeks.mockResolvedValue([]);
  h.slot.mockResolvedValue(slotOf("2026-11-18", "S9"));
  h.settings.mockResolvedValue({ leadCut: 4 });
  // what was recorded on the day and shift being recorded now: MO-1's two welded
  h.prisma.handoverEntry.groupBy.mockImplementation(async ({ where }: { where: { dept: string } }) => (where.dept === "Welding" ? [{ mo: "MO-1", item: "TN", _sum: { qty: 2 } }] : []));
  // the transformers' ledger: MO-1's two welded were recorded today; a row with no MO counts on no order
  h.ledger.mockResolvedValue([
    row("MO-1", "Cut", "TN", 4), row("MO-1", "Cut", "TN", 2), row("MO-1", "Welding", "TN", 2, "2026-11-18"),
    row("MO-2", "Cut", "TN", 14), row("MO-9", "Cut", "TN", 5), { ...row("", "Cut", "TN", 9), mo: null },
  ]);
});

describe("getFloorList — a transformer department's lines", () => {
  it("reads the open orders' totals as the Plan Tracker shows them — each capped at its order — with today's records", async () => {
    const d = await getFloorList("Welding", "2026-11-18");
    expect(d).toMatchObject({ line: "TR", dept: "Welding", label: "Welding", fromLabel: "Fabrication" });
    expect(d.lines).toHaveLength(1);
    // MO-2's 14 cut read as its order's 10; the closed MO-9 is not on the Floor
    expect(d.lines[0]).toMatchObject({ key: "B-1|TN", description: "1000 · 13.8/0.4", received: 16, done: 2, waiting: 14, today: 2 });
    expect(d.lines[0].rows.map((r) => [r.mo, r.received, r.done, r.waiting, r.today])).toEqual([["MO-1", 6, 2, 4, 2], ["MO-2", 10, 0, 10, 0]]);
    // the totals read off the request's own ledger; what was recorded today is this
    // department's own rows, on the day a record made now lands on
    expect(h.ledger).toHaveBeenCalledWith("TR");
    expect(h.prisma.handoverEntry.groupBy).toHaveBeenCalledTimes(2);
    expect(h.prisma.handoverEntry.groupBy).toHaveBeenCalledWith(expect.objectContaining({ where: { mo: { not: null }, dept: "Welding", date: new Date("2026-11-18T00:00:00.000Z"), OR: [{ shift: "S9" }, { shift: null }], item: { notIn: ["PNL"] } } }));
    // and what a person typed on the factory's day — by when it was typed, whatever shift it counts on
    // (Cairo's midnight of the 18th is 22:00 UTC on the 17th)
    expect(h.prisma.handoverEntry.groupBy).toHaveBeenCalledWith(expect.objectContaining({ where: { mo: { not: null }, dept: "Welding", source: { in: ["floor", "tracker", "worklist", "photo"] }, createdAt: { gte: new Date("2026-11-17T22:00:00.000Z") }, item: { notIn: ["PNL"] } } }));
    expect(d.lines[0]).toMatchObject({ typed: 2 });
    expect(d.recording).toEqual({ dayISO: "2026-11-18", shift: "S9", today: true });
    // Shot Blast's page counts none of the welding
    expect((await getFloorList("ShotBlast", "2026-11-18")).lines[0]).toMatchObject({ received: 2, today: 0 });
  });

  it("before the morning cut-off, counts what was recorded on the night shift of the working day before", async () => {
    h.slot.mockResolvedValue(slotOf("2026-11-17", "S11"));
    const d = await getFloorList("Welding", "2026-11-18");
    // the night's rows of the day before alone: that day's own day-shift records are not this morning's
    expect(h.prisma.handoverEntry.groupBy).toHaveBeenCalledWith(expect.objectContaining({ where: { mo: { not: null }, dept: "Welding", date: new Date("2026-11-17T00:00:00.000Z"), shift: "S11", item: { notIn: ["PNL"] } } }));
    expect(d.recording).toEqual({ dayISO: "2026-11-17", shift: "S11", today: false });
    expect(d.lines[0].today).toBe(2);
    // the waits are still counted to today
    expect(d.lines[0]).toMatchObject({ sinceISO: "2026-11-10", ageDays: 8 });
  });

  it("reads each line's wait off the ledger — the oldest piece the department before handed over and this one has not done", async () => {
    // MO-1: 4 cut on the 10th, 2 on the 14th, 2 welded: 2 of the first 4 still wait, since the 10th
    h.ledger.mockResolvedValue([row("MO-1", "Cut", "TN", 2, "2026-11-14"), row("MO-1", "Cut", "TN", 4), row("MO-1", "Welding", "TN", 2, "2026-11-18"), row("MO-2", "Cut", "TN", 3, "2026-11-18")]);
    const d = await getFloorList("Welding", "2026-11-18");
    expect(d.lines[0].rows.map((r) => [r.mo, r.sinceISO, r.ageDays])).toEqual([["MO-1", "2026-11-10", 8], ["MO-2", "2026-11-18", 0]]);
    // the line's is its longest
    expect(d.lines[0]).toMatchObject({ sinceISO: "2026-11-10", ageDays: 8 });
    // Shot Blast waits on what Welding recorded today; what Fabrication took back comes off its latest records
    expect((await getFloorList("ShotBlast", "2026-11-18")).lines[0]).toMatchObject({ sinceISO: "2026-11-18", ageDays: 0 });
    h.ledger.mockResolvedValue([row("MO-1", "Cut", "TN", 4), row("MO-1", "Cut", "TN", 2, "2026-11-14"), row("MO-1", "Cut", "TN", -4, "2026-11-15")]);
    expect((await getFloorList("Welding", "2026-11-18")).lines[0]).toMatchObject({ waiting: 2, sinceISO: "2026-11-10", ageDays: 8 });
  });

  it("reads the weekly plans' needs of a merged line only", async () => {
    h.weeks.mockResolvedValue([[{ items: ["TN"], rows: [{ mos: ["MO-2"], items: { TN: { req: 3, na: 0, over: 0, cut: 3, weld: 0, shb: 0, finish: 0, delivered: 0, mos: ["MO-2"] } } }] }]]);
    const d = await getFloorList("Welding", "2026-11-18");
    expect(h.weeks).toHaveBeenCalledExactlyOnceWith(["MO-1", "MO-2"]);
    expect(d.weekNeeds).toEqual([{ "MO-2|TN": 3 }]);
    expect(h.lines.every((l) => l === "TR")).toBe(true);
    // someone who cannot record needs no preview: the weekly plans are not read for them
    h.weeks.mockClear();
    expect((await getFloorList("Welding", "2026-11-18", { preview: false })).weekNeeds).toEqual([]);
    expect(h.weeks).not.toHaveBeenCalled();
  });

  it("asks for no weekly plan when no line is merged, and reads Shot Blast off Welding", async () => {
    h.orders.mockResolvedValue([order("MO-1")]);
    const d = await getFloorList("ShotBlast", "2026-11-18");
    expect(h.weeks).not.toHaveBeenCalled();
    expect(d).toMatchObject({ fromLabel: "Welding", lines: [{ received: 2, done: 0, waiting: 2 }] });
  });

  it("leaves an order on hold in its line, taking nothing, and an N/A component out", async () => {
    h.orders.mockResolvedValue([order("MO-1", { holdAt: new Date("2026-11-10T08:00:00Z") }), order("MO-2", { excludedItems: "TN" })]);
    // nothing recorded today: the held order's waiting pieces alone list no line
    h.prisma.handoverEntry.groupBy.mockResolvedValue([]);
    h.ledger.mockResolvedValue([row("MO-1", "Cut", "TN", 6), row("MO-2", "Cut", "TN", 6)]);
    expect((await getFloorList("Welding", "2026-11-18")).lines).toEqual([]);
  });
});

describe("getFabFloorList — Fabrication's lines, from the weekly plans", () => {
  /** A weekly plan's day asking `req` tanks of one order, `cut` of them cut — as the weekly Plan Tracker reads it. */
  const day = (iso: string, mo: string, req: number, cut: number) => ({
    iso, label: iso, isToday: false, isPast: false, req, covered: 0, items: ["TN"],
    rows: [{ bom: "B-1", soi: null, description: null, urgent: false, mos: [mo], req, items: { TN: { req, na: 0, osp: 0, over: 0, cut, weld: 0, shb: 0, finish: 0, delivered: 0, mos: [mo] } } }],
  });

  it("lists what the plans ask of Fabrication by today — the lead days before a delivery — with the backlog, and what was cut on the slot", async () => {
    h.orders.mockResolvedValue([order("MO-1"), order("MO-2"), order("MO-3"), order("MO-9", { status: "closed" })]);
    h.ledger.mockResolvedValue([row("MO-1", "Cut", "TN", 6), row("MO-1", "Welding", "TN", 2), row("MO-9", "Cut", "TN", 5)]);
    h.prisma.handoverEntry.groupBy.mockImplementation(async ({ where }: { where: { dept: string } }) => (where.dept === "Cut" ? [{ mo: "MO-1", item: "TN", _sum: { qty: 1 } }] : []));
    h.weeks.mockResolvedValue([
      [day("2026-11-14", "MO-1", 8, 6)], // due 10 Nov, 2 still to cut: backlog
      [day("2026-11-22", "MO-2", 4, 0), day("2026-11-23", "MO-3", 5, 0), day("2026-11-20", "MO-9", 3, 0)], // due 18 Nov: today's; 19 Nov: not yet; a closed order
    ]);
    const d = await getFabFloorList("2026-11-18");
    expect(d).toMatchObject({ line: "TR", dept: "Cut", label: "Fabrication", plan: { leadDays: 4 }, recording: { dayISO: "2026-11-18", shift: "S9", today: true } });
    expect(d.lines).toHaveLength(1);
    expect(d.lines[0]).toMatchObject({ key: "B-1|TN", received: 20, done: 6, waiting: 6, today: 1, sinceISO: "2026-11-10", ageDays: 8 });
    expect(d.lines[0].rows.map((r) => [r.mo, r.done, r.waiting, r.takeBack, r.today, r.ageDays])).toEqual([["MO-1", 6, 2, 4, 1, 8], ["MO-2", 0, 4, 0, 0, 0]]);
    // every plan that still lists an open order is read once, as the transformers'
    expect(h.weeks).toHaveBeenCalledExactlyOnceWith();
    expect(h.lines).toEqual(["TR"]);
    // the merged line's figure fills what the plans ask of its own orders first
    expect(d.weekNeeds).toEqual([{ "MO-1|TN": 2 }, { "MO-2|TN": 4 }]);
    // the plant's own lead rules: with 6 days MO-3's promise is due too
    h.settings.mockResolvedValue({ leadCut: 6 });
    expect((await getFabFloorList("2026-11-18")).lines[0].rows.map((r) => r.mo)).toEqual(["MO-1", "MO-2", "MO-3"]);
  });

  it("lists nothing when no weekly plan asks anything by today", async () => {
    h.prisma.handoverEntry.groupBy.mockResolvedValue([]);
    expect((await getFabFloorList("2026-11-18")).lines).toEqual([]);
  });
});

describe("getLvFloorList — a panel stage's lines", () => {
  const panel = (mo: string, state: Record<string, number>, over: Record<string, unknown> = {}) => ({
    mo, bom: "FG-1", product: "USS", customer: "SEC", urgent: false, priority: false, status: "open",
    hold: { onHold: false }, state: { required: 10, punch: 0, bend: 0, paint: 0, delivered: 0, ...state }, mbKind: null, parts: null, ...over,
  });

  /** A panel ledger row, as the stage's query hands it over. */
  const entry = (mo: string, item: string, dept: string, qty: number, dateISO: string, shift: string | null = "S9") => ({ mo, item, dept, qty, shift, date: new Date(`${dateISO}T00:00:00.000Z`) });

  it("lists what the stage before fed, one line an order, with today's records at the stage and how long it has waited", async () => {
    h.lvTracker.mockResolvedValue([panel("P-1", { punch: 8, bend: 5 }), panel("P-2", { punch: 3, bend: 3, paint: 1 }), panel("P-3", { punch: 9 }, { status: "closed" })]);
    h.prisma.handoverEntry.findMany.mockResolvedValue([
      entry("P-1", "PNL", "Punching", 6, "2026-11-12"), entry("P-1", "PNL", "Punching", 2, "2026-11-16"), entry("P-1", "PNL", "Bending", 5, "2026-11-18"),
      entry("P-2", "PNL", "Punching", 3, "2026-11-12"), entry("P-2", "PNL", "Bending", 3, "2026-11-13"),
    ]);
    const bend = await getLvFloorList("Bending", "2026-11-18");
    expect(bend).toMatchObject({ line: "LV", dept: "Bending", label: "LV Bending", fromLabel: "Punching", weekNeeds: [] });
    // P-2 is bent in full, 2 of it not painted yet: kept after the day's line, to take a figure back
    expect(bend.lines.map((l) => [l.key, l.description, l.received, l.done, l.waiting, l.today, l.finished])).toEqual([["P-1|PNL", "USS · SEC", 8, 5, 3, 5, false], ["P-2|PNL", "USS · SEC", 3, 3, 0, 0, true]]);
    // one of the 6 punched on the 12th is not bent yet; nothing waits on P-2, so it has no wait
    expect(bend.lines.map((l) => [l.sinceISO, l.ageDays])).toEqual([["2026-11-12", 6], [null, null]]);
    // the stage's own records and the ones that feed it — the press too, for a part pressed after its punch
    // — of the open orders alone
    expect(h.prisma.handoverEntry.findMany).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ where: expect.objectContaining({ mo: { in: ["P-1", "P-2"] }, dept: { in: ["Punching", "Pressing", "Bending"] } }) }));
    expect(h.prisma.handoverEntry.groupBy).not.toHaveBeenCalled();
    // painting takes what is bent — a panel is not welded
    h.prisma.handoverEntry.findMany.mockResolvedValue([entry("P-1", "PNL", "Bending", 5, "2026-11-18"), entry("P-2", "PNL", "Bending", 3, "2026-11-13"), entry("P-2", "PNL", "Painting", 1, "2026-11-14")]);
    const paint = await getLvFloorList("Painting", "2026-11-18");
    expect(paint.fromLabel).toBe("Bending");
    // the longest wait first
    expect(paint.lines.map((l) => [l.key, l.waiting, l.ageDays])).toEqual([["P-2|PNL", 2, 5], ["P-1|PNL", 5, 0]]);
    expect(h.prisma.handoverEntry.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: expect.objectContaining({ dept: { in: ["Bending", "Painting"] } }) }));
    // no open order: nothing is read
    h.lvTracker.mockResolvedValue([panel("P-3", { punch: 9 }, { status: "closed" })]);
    h.prisma.handoverEntry.findMany.mockClear();
    expect((await getLvFloorList("Painting", "2026-11-18")).lines).toEqual([]);
    expect(h.prisma.handoverEntry.findMany).not.toHaveBeenCalled();
  });

  it("before the morning cut-off, counts the night shift's records of the working day before as recorded now", async () => {
    h.slot.mockResolvedValue(slotOf("2026-11-17", "S11"));
    h.lvTracker.mockResolvedValue([panel("P-1", { punch: 8, bend: 6 })]);
    h.prisma.handoverEntry.findMany.mockResolvedValue([
      entry("P-1", "PNL", "Punching", 8, "2026-11-12"),
      // yesterday's day shift, yesterday's night (typed this morning), a row of yesterday with no shift, and a row of today
      entry("P-1", "PNL", "Bending", 2, "2026-11-17", "S9"), entry("P-1", "PNL", "Bending", 2, "2026-11-17", "S11"), entry("P-1", "PNL", "Bending", 1, "2026-11-17", null), entry("P-1", "PNL", "Bending", 1, "2026-11-18", "S9"),
    ]);
    const bend = await getLvFloorList("Bending", "2026-11-18");
    expect(bend.recording).toEqual({ dayISO: "2026-11-17", shift: "S11", today: false });
    expect(bend.lines.map((l) => [l.key, l.done, l.today, l.ageDays])).toEqual([["P-1|PNL", 6, 2, 6]]);
    // on the day shift's slot a row with no shift counts with it: an import or a row dated by hand is still today's
    h.slot.mockResolvedValue(slotOf("2026-11-17", "S9"));
    expect((await getLvFloorList("Bending", "2026-11-18")).lines[0].today).toBe(3);
  });

  it("keeps a stage's line for the day once its night-shift figure, typed this morning, is off the slot", async () => {
    // typed at 07:56 Cairo for the night shift of the 17th; the slot has turned to the 18th's day shift
    h.slot.mockResolvedValue(slotOf("2026-11-18", "S9"));
    h.lvTracker.mockResolvedValue([panel("P-1", { punch: 8, bend: 8 })]);
    h.prisma.handoverEntry.findMany.mockResolvedValue([
      entry("P-1", "PNL", "Punching", 8, "2026-11-12"),
      { ...entry("P-1", "PNL", "Bending", 6, "2026-11-12"), source: "import", createdAt: new Date("2026-11-12T08:00:00.000Z") },
      { ...entry("P-1", "PNL", "Bending", 2, "2026-11-17", "S11"), source: "floor", createdAt: new Date("2026-11-18T05:56:00.000Z") },
    ]);
    const [line] = (await getLvFloorList("Bending", "2026-11-18")).lines;
    expect(line).toMatchObject({ waiting: 0, today: 0, typed: 2, finished: false });
  });

  it("a part pressed after its punch waits since its press; a whole-box record counts for each part", async () => {
    const state = (s: Record<string, number>) => ({ required: 10, punch: 0, bend: 0, paint: 0, delivered: 0, ...s });
    h.lvTracker.mockResolvedValue([panel("M-1", { punch: 4 }, {
      mbKind: "D",
      parts: [{ part: "BOX", item: "MB-BOX", state: state({ punched: 7, punch: 4, bend: 1 }) }, { part: "DOOR", item: "MB-DOOR", state: state({ punch: 6, bend: 2 }) }],
    })]);
    h.prisma.handoverEntry.findMany.mockResolvedValue([
      entry("M-1", "MB-BOX", "Punching", 7, "2026-11-01"), entry("M-1", "MB-BOX", "Pressing", 4, "2026-11-15"), entry("M-1", "MB-BOX", "Bending", 1, "2026-11-16"),
      entry("M-1", "MB-DOOR", "Punching", 4, "2026-11-10"), entry("M-1", "PNL", "Punching", 2, "2026-11-17"), entry("M-1", "PNL", "Bending", 2, "2026-11-18"),
    ]);
    const lines = (await getLvFloorList("Bending", "2026-11-18")).lines;
    // the box: pressed on the 15th (the punch of the 1st feeds the press, not bending); the box-wide bend of today counts on both
    expect(lines.map((l) => [l.item, l.today, l.sinceISO, l.ageDays])).toEqual([["MB-DOOR", 2, "2026-11-10", 8], ["MB-BOX", 2, "2026-11-15", 3]]);
  });
});
