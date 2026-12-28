import { describe, expect, it } from "vitest";
import { lvPartGroups, lvPartValue, lvRowBottleneck, lvTraceWhole } from "./trackerView";
import { lvPartSum } from "./meterBox";
import type { LvState } from "./lv";
import type { MbPartState } from "./meterBox";

// The LV / MB Plan Tracker's parts on top, as the transformers' components (#619).
const st = (required: number, punch: number, bend: number, paint: number, extra: Partial<LvState> = {}): LvState => ({ required, punch, bend, paint, delivered: 0, ...extra });
const part = (p: MbPartState["part"], s: LvState): MbPartState => ({ part: p, item: p, state: s });

describe("LV / MB parts as column groups (#619)", () => {
  it("lists the parts in the plan's order, Press only on a pressed part, Weld only where a plan counts it", () => {
    const rows = [{ parts: [part("HNG", st(30, 30, 9, 0)), part("BOX", st(10, 6, 4, 0, { punched: 8, weld: 2 }))] }, { parts: [part("DOOR", st(10, 10, 10, 10))] }, { parts: null }];
    const groups = lvPartGroups(rows, ["Punching", "Bending", "Painting"]);
    expect(groups.map((g) => g.part)).toEqual(["BOX", "DOOR", "HNG"]);
    expect(groups[0].cols).toEqual(["Punching", "Pressing", "Bending", "Welding", "Painting"]);
    expect(groups[1].cols).toEqual(["Punching", "Bending", "Painting"]);
    expect(lvPartGroups(rows, ["Painting"])[0].cols).toEqual(["Painting"]);
  });

  it("reads a part's step: the punch is the punched, the press the pressed; none where the part has no such step", () => {
    const box = st(10, 6, 4, 0, { punched: 8 });
    expect([lvPartValue(box, "Punching"), lvPartValue(box, "Pressing"), lvPartValue(box, "Welding")]).toEqual([8, 6, null]);
    expect(lvPartValue(st(10, 5, 3, 1), "Pressing")).toBeNull();
  });

  it("outlines one cell an order: the part least painted, at its first short step", () => {
    expect(lvRowBottleneck([part("BOX", st(10, 10, 10, 5)), part("HNG", st(30, 30, 9, 3))])).toEqual({ part: "HNG", col: "Bending" });
    // pressed: punched in full, the press short
    expect(lvRowBottleneck([part("BOX", st(10, 6, 4, 0, { punched: 10 }))])).toEqual({ part: "BOX", col: "Pressing" });
    expect(lvRowBottleneck([part("BOX", st(10, 10, 10, 10))])).toBeNull();
  });

  it("names a part not begun once the order has begun (R031), at its first step; none while nothing is begun", () => {
    const none = st(30, 0, 0, 0);
    expect(lvRowBottleneck([part("BOX", st(10, 10, 10, 5)), part("HNG", none)])).toEqual({ part: "HNG", col: "Punching" });
    // both with nothing painted: the one at the earlier step
    expect(lvRowBottleneck([part("BOX", st(10, 10, 4, 0)), part("HNG", none)])).toEqual({ part: "HNG", col: "Punching" });
    // pressed: the punch alone begins the order
    expect(lvRowBottleneck([part("BOX", st(10, 0, 0, 0, { punched: 4 })), part("HNG", none)])).toEqual({ part: "HNG", col: "Punching" });
    expect(lvRowBottleneck([part("BOX", st(10, 0, 0, 0)), part("HNG", none)])).toBeNull();
    // punched in full and short on the press stands after one nobody has cut
    expect(lvRowBottleneck([part("BOX", st(10, 6, 0, 0, { punched: 10 })), part("HNG", none)])).toEqual({ part: "HNG", col: "Punching" });
    // both at the cutting: the one nobody has cut, not the one half cut
    expect(lvRowBottleneck([part("BOX", st(10, 2, 0, 0)), part("HNG", none)])).toEqual({ part: "HNG", col: "Punching" });
    // a part the order does not need holds nothing
    expect(lvRowBottleneck([part("BOX", st(10, 10, 10, 10)), part("HNG", st(0, 0, 0, 0))])).toBeNull();
  });

  it("sums a part over a BoM's orders: an order with no press or no weld on its plan owes none", () => {
    const sum = lvPartSum([st(10, 6, 4, 0, { punched: 8, weld: 10 }), st(10, 5, 5, 5)]);
    expect(sum).toEqual({ required: 20, punch: 11, punched: 13, bend: 9, weld: 20, paint: 5, delivered: 0 });
    expect(lvPartSum([st(10, 5, 5, 5)])).toEqual(st(10, 5, 5, 5));
  });
});

describe("an LV / MB trace's wholes (#1156)", () => {
  const s = (required: number, punch: number, bend: number, paint: number, x: Partial<LvState> = {}): LvState => ({ required, punch, bend, paint, delivered: 0, ...x });
  const a = { state: s(5, 0, 0, 0, { weld: 0 }) }, b = { state: s(20, 5, 0, 0, { weld: 10 }) };

  it("stand where each order's slowest part stands", () => {
    expect(lvTraceWhole([a, b])).toMatchObject({ required: 25, punch: 5, bend: 0, weld: 10 });
  });
});
