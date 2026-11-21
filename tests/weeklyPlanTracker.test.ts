import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ---- mock harness for the weekly plan tracker loader --------------------------
// The loader is pure shaping around four Prisma reads. We stub those reads and
// assert on the shape it hands the table: which promises count as work owed,
// which stay visible as N/A, and how outsourced (OSP) pieces are credited.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    prisma: {
      plan: { findMany: fn() },
      planSchedule: { findMany: fn(), groupBy: vi.fn(async () => []) },
      masterOrder: { findMany: fn() },
      handoverEntry: { groupBy: fn(), findMany: fn() },
      closeoutEntry: { findMany: fn(), findUnique: fn() },
      closedBaseline: { findMany: vi.fn(async () => [] as { mo: string; item: string; qty: number }[]) },
      closedBaselineRun: { findUnique: vi.fn(async () => ({ takenAt: new Date("2026-11-21T12:00:00Z") })) },
    },
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));

import { getWeeklyPlanTracker } from "@/lib/server/weeklyPlanTracker";
import { utcDate } from "@/lib/domain/dates";

const D1 = utcDate(2026, 8, 10);
const D2 = utcDate(2026, 8, 12);

function order(mo: string, extra: Record<string, unknown> = {}) {
  return { mo, soi: null, urgent: false, excludedItems: null, ospCF: 0, ospTC: 0, ospTN: 0, ospCB: 0, ...extra };
}
function sched(mo: string, item: string, qty: number, ovenDate: Date, bom = "B-1") {
  return { bom, mo, soi: null, description: null, item, ovenDate, qty };
}

beforeEach(() => {
  vi.clearAllMocks();
  h.prisma.plan.findMany.mockResolvedValue([{ planNo: 34, startDate: utcDate(2026, 8, 8) }]);
  h.prisma.masterOrder.findMany.mockResolvedValue([]);
  h.prisma.handoverEntry.groupBy.mockResolvedValue([]);
});

describe("getWeeklyPlanTracker — N/A (excludedItems) promises", () => {
  it("keeps a fully N/A promise visible but out of every total", async () => {
    h.prisma.masterOrder.findMany.mockResolvedValue([order("MO-1", { excludedItems: "CB" })]);
    h.prisma.planSchedule.findMany.mockResolvedValue([sched("MO-1", "CB", 10, D1)]);

    const t = await getWeeklyPlanTracker(34);
    const day = t.days[0];
    const cell = day.rows[0].items.CB!;

    // the plan's ask stays on the sheet…
    expect(day.rows).toHaveLength(1);
    expect(cell.req).toBe(10);
    expect(cell.na).toBe(10);
    // …but it is not work owed: no total, no coverage, no row requirement
    expect(day.rows[0].req).toBe(0);
    expect(day.req).toBe(0);
    expect(t.req).toBe(0);
    expect(t.covered).toBe(0);
  });

  it("counts only the non-N/A components of a mixed project row", async () => {
    h.prisma.masterOrder.findMany.mockResolvedValue([order("MO-1", { excludedItems: "CB" })]);
    h.prisma.planSchedule.findMany.mockResolvedValue([
      sched("MO-1", "CF", 10, D1),
      sched("MO-1", "CB", 10, D1),
    ]);
    h.prisma.handoverEntry.groupBy.mockResolvedValue([
      { mo: "MO-1", dept: "Welding", item: "CF", _sum: { qty: 4 } },
      // output logged against the N/A component must not resurrect it
      { mo: "MO-1", dept: "Welding", item: "CB", _sum: { qty: 3 } },
    ]);

    const t = await getWeeklyPlanTracker(34);
    const row = t.days[0].rows[0];

    expect(row.req).toBe(10); // the CF promise only
    expect(row.items.CF).toMatchObject({ req: 10, na: 0, weld: 4 });
    expect(row.items.CB).toMatchObject({ req: 10, na: 10, weld: 0 });
    expect(t.req).toBe(10);
  });

  it("does not flag the same component on an order that still needs it", async () => {
    h.prisma.masterOrder.findMany.mockResolvedValue([
      order("MO-1", { excludedItems: "CB" }),
      order("MO-2"),
    ]);
    h.prisma.planSchedule.findMany.mockResolvedValue([
      sched("MO-1", "CB", 10, D1),
      sched("MO-2", "CB", 6, D1),
    ]);

    const t = await getWeeklyPlanTracker(34);
    const cell = t.days[0].rows[0].items.CB!;

    // MO-1's 10 are N/A, MO-2's 6 are real work — the cell says both
    expect(cell).toMatchObject({ req: 16, na: 10 });
    expect(t.days[0].req).toBe(6);
  });
});

describe("getWeeklyPlanTracker — outsourced (OSP) pieces", () => {
  it("credits OSP as covered and says how many pieces were OSP", async () => {
    h.prisma.masterOrder.findMany.mockResolvedValue([order("MO-1", { ospCB: 5 })]);
    h.prisma.planSchedule.findMany.mockResolvedValue([sched("MO-1", "CB", 5, D1)]);

    const t = await getWeeklyPlanTracker(34);
    const cell = t.days[0].rows[0].items.CB!;

    expect(cell).toMatchObject({ req: 5, na: 0, osp: 5, weld: 5, finish: 5, cut: 0 });
    expect(t.days[0].covered).toBe(5); // arrives without our departments working
  });

  it("measures an order with a quantity against all of it — the OSP pieces are not taken off twice", async () => {
    // 10 TN, 4 bought out, nothing painted here yet: the promise of 10 is 4/10 met, not 4/6
    h.prisma.masterOrder.findMany.mockResolvedValue([order("MO-1", { planQty: 10, ospTN: 4 })]);
    h.prisma.planSchedule.findMany.mockResolvedValue([sched("MO-1", "TN", 10, D1)]);

    const t = await getWeeklyPlanTracker(34);
    const cell = t.days[0].rows[0].items.TN!;

    expect(cell).toMatchObject({ req: 10, over: 0, osp: 4, finish: 4 });
    expect(t.days[0].req).toBe(10);
    expect(t.covered).toBe(4);
  });

  it("waterfalls the OSP credit to the earliest promise first", async () => {
    h.prisma.masterOrder.findMany.mockResolvedValue([order("MO-1", { ospCB: 5 })]);
    h.prisma.planSchedule.findMany.mockResolvedValue([
      sched("MO-1", "CB", 3, D1),
      sched("MO-1", "CB", 4, D2),
    ]);

    const t = await getWeeklyPlanTracker(34);
    const [day1, day2] = t.days;

    expect(day1.rows[0].items.CB).toMatchObject({ osp: 3, finish: 3 });
    expect(day2.rows[0].items.CB).toMatchObject({ osp: 2, finish: 2 });
  });
});

// ---- output logged against the PROJECT, with no order number ----------------
// The Daily Logs form has no MO field and older log files have no MO column, so
// a lot of genuine output carries bom + item and nothing else. Reading progress
// by MO alone made that work invisible: finished promises showed as untouched.

/** a ledger group; `mo: null` = recorded on the project, not on an order */
function log(dept: string, item: string, qty: number, opts: { mo?: string | null; bom?: string } = {}) {
  return { mo: opts.mo ?? null, bom: opts.bom ?? "B-1", dept, item, _sum: { qty } };
}

describe("getWeeklyPlanTracker — output logged without an order number", () => {
  it("counts it against the project's promise", async () => {
    h.prisma.masterOrder.findMany.mockResolvedValue([order("MO-1")]);
    h.prisma.planSchedule.findMany.mockResolvedValue([sched("MO-1", "TC", 6, D1)]);
    h.prisma.handoverEntry.groupBy.mockResolvedValue([
      log("Cut", "TC", 6),
      log("Welding", "TC", 6),
      log("Painting", "TC", 6),
    ]);

    const t = await getWeeklyPlanTracker(34);

    expect(t.days[0].rows[0].items.TC).toMatchObject({ req: 6, cut: 6, weld: 6, finish: 6 });
    expect(t.covered).toBe(6); // finished, and now it reads finished
  });

  it("fills only what the order-tagged figures left short", async () => {
    h.prisma.masterOrder.findMany.mockResolvedValue([order("MO-1")]);
    h.prisma.planSchedule.findMany.mockResolvedValue([sched("MO-1", "TC", 10, D1)]);
    h.prisma.handoverEntry.groupBy.mockResolvedValue([
      log("Welding", "TC", 4, { mo: "MO-1" }), // 4 on the order…
      log("Welding", "TC", 6), // …6 more on the project alone
    ]);

    const t = await getWeeklyPlanTracker(34);

    expect(t.days[0].rows[0].items.TC).toMatchObject({ req: 10, weld: 10 });
  });

  it("waterfalls to the earliest promise and never counts the same piece twice", async () => {
    h.prisma.masterOrder.findMany.mockResolvedValue([order("MO-1")]);
    h.prisma.planSchedule.findMany.mockResolvedValue([
      sched("MO-1", "TC", 3, D1),
      sched("MO-1", "TC", 4, D2),
    ]);
    h.prisma.handoverEntry.groupBy.mockResolvedValue([log("Welding", "TC", 5)]);

    const t = await getWeeklyPlanTracker(34);

    expect(t.days[0].rows[0].items.TC).toMatchObject({ weld: 3 }); // filled first
    expect(t.days[1].rows[0].items.TC).toMatchObject({ weld: 2 }); // only the overflow
  });

  it("splits it across the projects that own it, never across other projects", async () => {
    h.prisma.masterOrder.findMany.mockResolvedValue([order("MO-1"), order("MO-2")]);
    h.prisma.planSchedule.findMany.mockResolvedValue([
      sched("MO-1", "TC", 5, D1, "B-1"),
      sched("MO-2", "TC", 5, D1, "B-2"),
    ]);
    h.prisma.handoverEntry.groupBy.mockResolvedValue([log("Welding", "TC", 5, { bom: "B-1" })]);

    const t = await getWeeklyPlanTracker(34);
    const rows = Object.fromEntries(t.days[0].rows.map((r) => [r.bom, r]));

    expect(rows["B-1"].items.TC).toMatchObject({ weld: 5 });
    expect(rows["B-2"].items.TC).toMatchObject({ weld: 0 });
  });

  it("reads the core's finish as shot blast, not painting", async () => {
    h.prisma.masterOrder.findMany.mockResolvedValue([order("MO-1")]);
    h.prisma.planSchedule.findMany.mockResolvedValue([sched("MO-1", "CF", 4, D1)]);
    h.prisma.handoverEntry.groupBy.mockResolvedValue([
      log("ShotBlast", "CF", 4), // the core's real final stage
      log("Painting", "CF", 4), // the core is never painted — must not count
    ]);

    const t = await getWeeklyPlanTracker(34);

    expect(t.days[0].rows[0].items.CF).toMatchObject({ finish: 4 });
    expect(t.covered).toBe(4);
  });

  it("cannot resurrect a promise the order marked N/A", async () => {
    h.prisma.masterOrder.findMany.mockResolvedValue([order("MO-1", { excludedItems: "CB" })]);
    h.prisma.planSchedule.findMany.mockResolvedValue([sched("MO-1", "CB", 10, D1)]);
    h.prisma.handoverEntry.groupBy.mockResolvedValue([log("Welding", "CB", 10)]);

    const t = await getWeeklyPlanTracker(34);

    expect(t.days[0].rows[0].items.CB).toMatchObject({ req: 10, na: 10, weld: 0 });
    expect(t.req).toBe(0);
  });
});

// ---- a promise the sheet asks for TWICE ---------------------------------------
// Planners repeat an outstanding line on a later day. The order's own quantity
// is the ceiling: the repeat is shown, but it is not a second thing to make —
// otherwise a finished, closed order sits on the sheet reading 0% forever.

describe("getWeeklyPlanTracker — a promise repeated later in the same plan", () => {
  it("owes the order's quantity once, and flags the repeat", async () => {
    h.prisma.masterOrder.findMany.mockResolvedValue([order("MO-1", { planQty: 2 })]);
    h.prisma.planSchedule.findMany.mockResolvedValue([
      sched("MO-1", "CB", 2, D1),
      sched("MO-1", "CB", 2, D2), // the same 2 pcs, asked for again
    ]);
    h.prisma.handoverEntry.groupBy.mockResolvedValue([
      { mo: "MO-1", bom: "B-1", dept: "Painting", item: "CB", _sum: { qty: 2 } },
    ]);

    const t = await getWeeklyPlanTracker(34);
    const [day1, day2] = t.days;

    expect(day1.rows[0].items.CB).toMatchObject({ req: 2, over: 0, finish: 2 });
    // the repeat still shows what the sheet asked, but owes nothing
    expect(day2.rows[0].items.CB).toMatchObject({ req: 2, over: 2, finish: 0 });
    expect(day2.req).toBe(0);
    // the week asks for 2, not 4 — and all 2 are done
    expect(t.req).toBe(2);
    expect(t.covered).toBe(2);
  });

  it("owes only the part that is new when a day repeats and adds", async () => {
    h.prisma.masterOrder.findMany.mockResolvedValue([order("MO-1", { planQty: 5 })]);
    h.prisma.planSchedule.findMany.mockResolvedValue([
      sched("MO-1", "CB", 3, D1),
      sched("MO-1", "CB", 4, D2), // 2 of these are new, 2 repeat
    ]);

    const t = await getWeeklyPlanTracker(34);

    expect(t.days[1].rows[0].items.CB).toMatchObject({ req: 4, over: 2 });
    expect(t.req).toBe(5); // the order's own quantity, once
  });

  it("does not cap an order the registry has no quantity for", async () => {
    h.prisma.masterOrder.findMany.mockResolvedValue([order("MO-1")]); // planQty absent
    h.prisma.planSchedule.findMany.mockResolvedValue([
      sched("MO-1", "CB", 2, D1),
      sched("MO-1", "CB", 2, D2),
    ]);

    const t = await getWeeklyPlanTracker(34);

    expect(t.days[1].rows[0].items.CB).toMatchObject({ req: 2, over: 0 });
    expect(t.req).toBe(4);
  });

  it("leaves the output for the promise that really owes it", async () => {
    // day 1 is the repeat's ceiling, so day 2 must not be starved of output
    h.prisma.masterOrder.findMany.mockResolvedValue([order("MO-1", { planQty: 4 })]);
    h.prisma.planSchedule.findMany.mockResolvedValue([
      sched("MO-1", "CB", 2, D1),
      sched("MO-1", "CB", 4, D2), // 2 new + 2 repeat
    ]);
    h.prisma.handoverEntry.groupBy.mockResolvedValue([
      { mo: "MO-1", bom: "B-1", dept: "Welding", item: "CB", _sum: { qty: 4 } },
    ]);

    const t = await getWeeklyPlanTracker(34);

    expect(t.days[0].rows[0].items.CB).toMatchObject({ weld: 2 });
    expect(t.days[1].rows[0].items.CB).toMatchObject({ req: 4, over: 2, weld: 2 });
  });

  it("does not double-count an N/A promise as a repeat", async () => {
    h.prisma.masterOrder.findMany.mockResolvedValue([order("MO-1", { planQty: 2, excludedItems: "CB" })]);
    h.prisma.planSchedule.findMany.mockResolvedValue([
      sched("MO-1", "CB", 2, D1),
      sched("MO-1", "CB", 2, D2),
    ]);

    const t = await getWeeklyPlanTracker(34);

    expect(t.days[0].rows[0].items.CB).toMatchObject({ req: 2, na: 2, over: 0 });
    expect(t.days[1].rows[0].items.CB).toMatchObject({ req: 2, na: 2, over: 0 });
    expect(t.req).toBe(0);
  });
});

describe("getWeeklyPlanTracker — closed in the ERP", () => {
  const done = (id: number, status: string, qty: number) => ({ id, ledgerId: 9, splitFromId: null, orderMo: null, orderItem: null, status, qty, doneAt: status === "Done" ? new Date("2026-11-24") : null, createdAt: new Date("2026-11-22") });

  it("waterfalls each order's Closed figure (its Delivered baseline plus the rows ticked Done since) over its promises, earliest first — any plan month", async () => {
    h.prisma.masterOrder.findMany.mockResolvedValue([order("MO-1", { months: "October 2026", source: "October 2026" }), order("MO-OLD", { months: "September 2026", source: "September 2026" })]);
    h.prisma.planSchedule.findMany.mockResolvedValue([sched("MO-1", "TN", 4, D1), sched("MO-1", "TN", 6, D2), sched("MO-OLD", "TC", 5, D1, "B-2")]);
    h.prisma.handoverEntry.findMany.mockResolvedValue([{ id: 9, mo: "MO-1", item: "TN" }]);
    h.prisma.closeoutEntry.findMany.mockResolvedValue([
      done(1, "Done", 5),
      done(2, "MO to be close", 3), // not closed in the ERP yet
    ]);
    h.prisma.closedBaseline.findMany.mockResolvedValueOnce([{ mo: "MO-1", item: "TN", qty: 2 }, { mo: "MO-OLD", item: "TC", qty: 1 }]);

    const t = await getWeeklyPlanTracker(34, { closeout: true });
    const cellOf = (i: number, bom: string, it: "TN" | "TC") => t.days[i].rows.find((r) => r.bom === bom)!.items[it]!;
    expect(cellOf(0, "B-1", "TN")).toMatchObject({ closeout: 4 });
    expect(cellOf(1, "B-1", "TN")).toMatchObject({ closeout: 3 });
    // an older order reads its baseline too
    expect(cellOf(0, "B-2", "TC")).toMatchObject({ closeout: 1 });
    expect(h.prisma.closedBaseline.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { mo: { in: ["MO-1", "MO-OLD"] } } }));
  });

  it("measures a day against the orders' own pieces, never the project's loose ones", async () => {
    h.prisma.masterOrder.findMany.mockResolvedValue([order("MO-NEW", { months: "October 2026" }), order("MO-OLD", { months: "September 2026" })]);
    h.prisma.planSchedule.findMany.mockResolvedValue([sched("MO-NEW", "TN", 4, D1), sched("MO-OLD", "TN", 6, D1)]);
    h.prisma.handoverEntry.findMany.mockResolvedValue([{ id: 9, mo: "MO-NEW", item: "TN" }]);
    h.prisma.closeoutEntry.findMany.mockResolvedValue([done(1, "Done", 4)]);
    const cell = (await getWeeklyPlanTracker(34, { closeout: true })).days[0].rows[0].items.TN!;
    expect(cell).toMatchObject({ closeout: 4 });
  });

  it("reads nothing of the ERP for the views that do not show it (the Cut worklist, the KPIs)", async () => {
    h.prisma.masterOrder.findMany.mockResolvedValue([order("MO-1", { months: "October 2026" })]);
    h.prisma.planSchedule.findMany.mockResolvedValue([sched("MO-1", "TN", 4, D1)]);
    const cell = (await getWeeklyPlanTracker(34)).days[0].rows[0].items.TN!;
    expect(cell.closeout).toBeUndefined();
    expect(h.prisma.closeoutEntry.findMany).not.toHaveBeenCalled();
    expect(h.prisma.closedBaseline.findMany).not.toHaveBeenCalled();
  });
});

describe("getWeeklyPlanTracker — one order over several weekly plans", () => {
  const S34 = utcDate(2026, 8, 8);
  const S35 = utcDate(2026, 8, 15);
  const D35 = utcDate(2026, 8, 17);
  type Where = { planNo?: number | { in: number[] }; date?: { lt: Date } };
  type Made = Partial<Record<"Cut" | "Welding" | "ShotBlast" | "Painting" | "Delivered", number>>;

  /** One order (TN) asked `week34` by plan 34 and `week35` by plan 35; `made` is all the ledger holds. */
  function setup(o: { qty: number | null; week34: number; week35: number; made: Made; before35?: Made }) {
    h.prisma.plan.findMany.mockResolvedValue([{ planNo: 35, startDate: S35 }, { planNo: 34, startDate: S34 }]);
    h.prisma.masterOrder.findMany.mockResolvedValue([order("MO-1", { planQty: o.qty })]);
    h.prisma.planSchedule.findMany.mockImplementation(async ({ where }: { where: Where }) => {
      if (typeof where.planNo === "object") return where.planNo.in.includes(34) ? [{ mo: "MO-1", item: "TN", qty: o.week34, ovenDate: D1, planNo: 34 }] : [];
      return where.planNo === 35 ? [sched("MO-1", "TN", o.week35, D35)] : [sched("MO-1", "TN", o.week34, D1)];
    });
    h.prisma.handoverEntry.groupBy.mockImplementation(async ({ where }: { where: Where }) =>
      Object.entries(where.date ? o.before35 ?? {} : o.made).map(([dept, qty]) => ({ mo: "MO-1", bom: "B-1", dept, item: "TN", _sum: { qty } })));
  }
  const tn = async (plan: number) => (await getWeeklyPlanTracker(plan)).days[0].rows[0].items.TN!;

  it("fills the earlier week first, then the next week of the same order", async () => {
    setup({ qty: 40, week34: 20, week35: 20, made: { Cut: 40 } });
    expect(await tn(35)).toMatchObject({ cut: 20 });
    expect((await tn(35)).ahead).toBeUndefined();
    // the earlier week reads its 20 and the 20 made past it — the next week's
    expect(await tn(34)).toMatchObject({ cut: 20, ahead: { cut: 20, weld: 0, shb: 0, finish: 0 } });
  });

  it("does not count last week's pieces again in the next week", async () => {
    setup({ qty: 40, week34: 20, week35: 20, made: { Cut: 20 } });
    expect(await tn(35)).toMatchObject({ cut: 0 });
  });

  it("gives what is made DURING the next week to the earlier week while it still waits — nothing reads done twice or ahead", async () => {
    // plan 34 asked 10 of 19 and plan 35 the other 9; the 19 were welded and
    // shot blasted only after plan 35 began, and 1 is painted so far
    setup({ qty: 19, week34: 10, week35: 9, made: { Cut: 19, Welding: 19, ShotBlast: 19, Painting: 1 } });
    const w35 = await tn(35);
    expect(w35).toMatchObject({ cut: 9, weld: 9, shb: 9, finish: 0 });
    expect(w35.ahead).toBeUndefined();
    // the painted piece is the earlier week's, and only there
    expect(await tn(34)).toMatchObject({ cut: 10, weld: 10, shb: 10, finish: 1 });
    expect(h.prisma.handoverEntry.groupBy).not.toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ date: expect.anything() }) }));
  });

  it("an order exactly finished shows nothing ahead in its last week", async () => {
    // 1 asked last week, the other 3 this week — all 4 made after this week began
    setup({ qty: 4, week34: 1, week35: 3, made: { Cut: 4, Welding: 4, ShotBlast: 4, Painting: 4 } });
    const w35 = await tn(35);
    expect(w35).toMatchObject({ cut: 3, weld: 3, shb: 3, finish: 3 });
    expect(w35.ahead).toBeUndefined();
  });

  it("a plan asking again for what the earlier week left reads the same pieces, and can reach its whole promise", async () => {
    // the order is 60: plan 34 asked 52 and got 19; plan 35 asks 43 — more than the 41 still to make
    setup({ qty: 60, week34: 52, week35: 43, made: { Cut: 19 } });
    expect(await tn(35)).toMatchObject({ req: 43, over: 0, cut: 2 }); // its 43 are the order's last: pieces 18 to 60
    setup({ qty: 60, week34: 52, week35: 43, made: { Cut: 60 } });
    expect(await tn(35)).toMatchObject({ cut: 43 });
    expect((await tn(35)).ahead).toBeUndefined();
  });

  it("an order finished before the plan that lists it again began reads done there, not 0", async () => {
    setup({ qty: 1, week34: 1, week35: 1, made: { Cut: 1, Welding: 1, ShotBlast: 1, Painting: 1 } });
    expect(await tn(35)).toMatchObject({ cut: 1, weld: 1, shb: 1, finish: 1 });
  });

  it("fills a promise carried over from last week with what is cut during this one", async () => {
    // week 34 asked all 20 and got 10 by its end; week 35 asks the 10 again
    setup({ qty: 20, week34: 20, week35: 10, made: { Cut: 20 } });
    expect(await tn(35)).toMatchObject({ cut: 10 });
  });

  it("the earlier week takes the outsourced pieces first — Fab, which never counts them, keeps its own", async () => {
    // 10 ordered, 4 bought out: plan 34 asked 5 (the 4 OSP and 1 cut), plan 35 the other 5
    setup({ qty: 10, week34: 5, week35: 5, made: { Cut: 6, Welding: 6 } });
    h.prisma.masterOrder.findMany.mockResolvedValue([order("MO-1", { planQty: 10, ospTN: 4 })]);
    expect(await tn(35)).toMatchObject({ cut: 5, weld: 5, osp: 0 });
    expect(await tn(34)).toMatchObject({ weld: 5, osp: 4 });
  });

  it("an order with no quantity goes by the day: what was logged before the plan began is the earlier week's", async () => {
    setup({ qty: null, week34: 20, week35: 10, made: { Cut: 20 }, before35: { Cut: 10 } });
    expect(await tn(35)).toMatchObject({ cut: 10 });
  });
});

describe("getWeeklyPlanTracker — the plan it opens on", () => {
  const plans = [{ planNo: 47, startDate: utcDate(2026, 11, 21) }, { planNo: 46, startDate: utcDate(2026, 11, 14) }];
  beforeEach(() => {
    h.prisma.plan.findMany.mockResolvedValue(plans);
    h.prisma.planSchedule.findMany.mockResolvedValue([]);
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it("opens on the plan of today's week, not on next week's imported early", async () => {
    vi.setSystemTime(new Date("2026-11-18T09:00:00Z"));
    expect(await getWeeklyPlanTracker(null)).toMatchObject({ planNo: 46, currentPlanNo: 46, planNos: [47, 46] });
    // next week's is still there to pick
    expect(await getWeeklyPlanTracker(47)).toMatchObject({ planNo: 47, currentPlanNo: 46 });
  });

  it("moves to the next plan the day its week begins, and an unknown plan falls back to today's", async () => {
    vi.setSystemTime(new Date("2026-11-21T09:00:00Z"));
    expect((await getWeeklyPlanTracker(null)).planNo).toBe(47);
    expect((await getWeeklyPlanTracker(999)).planNo).toBe(47);
  });

  it("opens on the plan that begins soonest while none has begun", async () => {
    vi.setSystemTime(new Date("2026-11-10T09:00:00Z"));
    expect((await getWeeklyPlanTracker(null)).planNo).toBe(46);
  });
});

describe("getWeeklyPlanTracker — the monthly plan beside a row", () => {
  it("counts nothing left on a closed order", async () => {
    h.prisma.masterOrder.findMany.mockResolvedValue([
      order("MO-1", { planQty: 10, bom: "B-1", months: "August 2026" }),
      order("MO-2", { planQty: 5, bom: "B-1", months: "August 2026", status: "closed" }),
    ]);
    h.prisma.planSchedule.findMany.mockResolvedValue([sched("MO-1", "TN", 10, D1)]);
    h.prisma.handoverEntry.groupBy.mockResolvedValue([{ mo: "MO-1", bom: "B-1", dept: "Cut", item: "TN", _sum: { qty: 4 } }]);
    const row = (await getWeeklyPlanTracker(34)).days[0].rows[0];
    // the month asks 15 in all; the closed order's 5, never cut, are not left to make
    expect(row.month?.TN).toMatchObject({ req: 15, left: { cut: 6 } });
  });
});

describe("getWeeklyPlanTracker — a project on several orders", () => {
  it("gives each order its own row with its own share and progress", async () => {
    h.prisma.masterOrder.findMany.mockResolvedValue([order("MO-1", { excludedItems: "CB", urgent: true }), order("MO-2")]);
    h.prisma.planSchedule.findMany.mockResolvedValue([
      sched("MO-1", "TN", 4, D1),
      sched("MO-2", "TN", 6, D1),
      sched("MO-1", "CB", 3, D1),
      sched("MO-2", "CB", 2, D1),
    ]);
    h.prisma.handoverEntry.groupBy.mockResolvedValue([
      { mo: "MO-2", bom: "B-1", dept: "Cut", item: "TN", _sum: { qty: 9 } }, // past its 6 — capped there
      { mo: "MO-1", bom: "B-1", dept: "Cut", item: "TN", _sum: { qty: 1 } },
    ]);

    const row = (await getWeeklyPlanTracker(34)).days[0].rows[0];
    expect(row.mos).toEqual(["MO-1", "MO-2"]);
    expect(row.items.TN).toMatchObject({ req: 10, cut: 7, mos: ["MO-1", "MO-2"] });

    const [o1, o2] = row.orders!;
    expect(o1).toMatchObject({ mo: "MO-1", urgent: true, req: 4 });
    expect(o1.items.TN).toMatchObject({ req: 4, na: 0, cut: 1, mos: ["MO-1"] });
    // N/A on the order: visible, nothing to record on
    expect(o1.items.CB).toMatchObject({ req: 3, na: 3, mos: [] });
    expect(o2).toMatchObject({ mo: "MO-2", urgent: false, req: 8 });
    expect(o2.items.TN).toMatchObject({ req: 6, cut: 6, mos: ["MO-2"] });
    expect(o2.items.CB).toMatchObject({ req: 2, na: 0, cut: 0, mos: ["MO-2"] });
  });

  it("leaves a project on one order without order rows", async () => {
    h.prisma.planSchedule.findMany.mockResolvedValue([sched("MO-1", "TN", 4, D1), sched("MO-1", "CB", 4, D1)]);
    const row = (await getWeeklyPlanTracker(34)).days[0].rows[0];
    expect(row.orders).toBeUndefined();
  });

  it("splits a repeated promise per order", async () => {
    // MO-1 needs 2: asked Monday and again Wednesday — Wednesday's ask is a repeat
    h.prisma.masterOrder.findMany.mockResolvedValue([order("MO-1", { planQty: 2 }), order("MO-2", { planQty: 5 })]);
    h.prisma.planSchedule.findMany.mockResolvedValue([
      sched("MO-1", "TN", 2, D1),
      sched("MO-1", "TN", 2, D2),
      sched("MO-2", "TN", 5, D2),
    ]);
    const wed = (await getWeeklyPlanTracker(34)).days[1].rows[0];
    expect(wed.items.TN).toMatchObject({ req: 7, over: 2 });
    expect(wed.orders![0].items.TN).toMatchObject({ req: 2, over: 2 });
    expect(wed.orders![0].req).toBe(0);
    expect(wed.orders![1].items.TN).toMatchObject({ req: 5, over: 0 });
  });
});
