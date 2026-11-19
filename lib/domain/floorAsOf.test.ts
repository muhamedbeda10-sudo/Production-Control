import { describe, expect, it } from "vitest";
import { ITEMS } from "./constants";
import { floorLots, type FloorLvOrder, type FloorRecord, type FloorTrOrder } from "./floor3d";
import { FLOOR_REPLAY_DAYS, lvOrdersFrom, recordsUpTo, replayDay, totalsOf, trOrdersFrom } from "./floorAsOf";

const rec = (mo: string, item: string, dept: string, d: number, qty: number): FloorRecord => ({ mo, item, dept, d, qty });
const tr = (over: Partial<FloorTrOrder> = {}): FloorTrOrder => ({
  mo: "MO-1", bom: "B-1", soi: null, kva: "500", colorRal: null, status: "open", urgent: false, onHold: false, required: 10,
  items: Object.fromEntries(ITEMS.map((it) => [it, { cut: 99, weld: 99, shp: 99, paint: 99, delivered: 99, excluded: it === "TC", eligible: it !== "AR" && it !== "MB", osp: it === "CB" ? 2 : 0 }])) as FloorTrOrder["items"],
  ...over,
});
const lv = (over: Partial<FloorLvOrder> = {}): FloorLvOrder => ({ mo: "LV-1", bom: "LV", soi: null, product: "USS", colorRal: null, status: "open", urgent: false, onHold: false, mbKind: null, state: { required: 20, punch: 99, bend: 99, paint: 99, delivered: 99 }, parts: null, ...over });

describe("replayDay", () => {
  it("is an earlier day the floor can show", () => {
    expect(replayDay("2026-11-17", "2026-11-19")).toBe("2026-11-17");
    expect(replayDay("2026-10-20", "2026-11-19")).toBe("2026-10-20");
  });
  it("is none for today, a later day, a day too far back, or anything that is not a day", () => {
    expect(FLOOR_REPLAY_DAYS).toBe(30);
    for (const asked of ["2026-11-19", "2026-11-20", "2026-10-19", "", null, undefined, "yesterday", "2026-13-40", "2026-11-17T00:00"]) expect(replayDay(asked, "2026-11-19"), String(asked)).toBeNull();
    // a day the calendar does not have, though it falls in the window by its letters
    expect(replayDay("2026-11-31", "2026-12-05")).toBeNull();
    expect(replayDay("2026-11-30", "2026-12-05")).toBe("2026-11-30");
  });
});

describe("the orders as their records had them", () => {
  const records = [
    rec("MO-1", "TN", "Cut", 100, 6), rec("MO-1", "TN", "Cut", 103, 9), rec("MO-1", "TN", "Welding", 101, 4), rec("MO-1", "TN", "Welding", 104, -1),
    rec("MO-1", "TN", "Delivered", 105, 2), rec("MO-2", "TN", "Cut", 100, 5),
    rec("LV-1", "PNL", "Punching", 100, 12), rec("LV-1", "PNL", "Bending", 102, 7), rec("LV-1", "PNL", "Painting", 104, 30),
  ];
  it("keeps the records up to the end of the day asked for", () => {
    expect(recordsUpTo(records, 101).map((r) => `${r.mo} ${r.dept} ${r.qty}`)).toEqual(["MO-1 Cut 6", "MO-1 Welding 4", "MO-2 Cut 5", "LV-1 Punching 12"]);
  });
  it("reads a transformer's stage totals off them, capped at the order's quantity, its flags as they are", () => {
    const [then] = trOrdersFrom([tr()], totalsOf(recordsUpTo(records, 101)));
    expect(then.items.TN).toMatchObject({ cut: 6, weld: 4, shp: 0, paint: 0, delivered: 0, eligible: true, excluded: false });
    const [now] = trOrdersFrom([tr()], totalsOf(records));
    // fifteen cut of an order of ten shows ten; the minus comes off welding
    expect(now.items.TN).toMatchObject({ cut: 10, weld: 3, delivered: 2 });
    // what the order leaves out and what is bought in are today's
    expect([now.items.TC.excluded, now.items.CB.osp, now.items.CF.cut]).toEqual([true, 2, 0]);
    // whatever else a row carries comes through as it is: the tracker's own rows are read the same way
    expect(trOrdersFrom([{ ...tr(), customer: "ACME" }], totalsOf(records))[0].customer).toBe("ACME");
  });
  it("reads a panel's state off them, as its tracker does", () => {
    const [then] = lvOrdersFrom([lv()], totalsOf(recordsUpTo(records, 102)));
    expect(then.state).toEqual({ required: 20, punch: 12, bend: 7, paint: 0, delivered: 0 });
    expect(lvOrdersFrom([lv()], totalsOf(records))[0].state.paint).toBe(20);
  });
  it("stands the pieces where they stood then", () => {
    const at = (day: number) => floorLots(trOrdersFrom([tr()], totalsOf(recordsUpTo(records, day))), lvOrdersFrom([lv()], totalsOf(recordsUpTo(records, day)))).map((l) => `${l.zone} ${l.qty} ${l.part}`);
    expect(at(100)).toEqual(["Cut 6 Tank", "Cut 12 Panel"]);
    expect(at(102)).toEqual(["Cut 2 Tank", "Cut 5 Panel", "Bending 7 Panel", "Welding 4 Tank"]);
  });
});
