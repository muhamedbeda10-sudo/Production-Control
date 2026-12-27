import { describe, expect, it } from "vitest";
import { formatDayShort } from "./format";
import { endKey, endSays, expectedSays, lastEnd, orderEnds, willBeLate, type DueOrder, type PartEnd } from "./orderEnd";

const part = (component: string, finish: string | null, more: Partial<PartEnd> = {}): PartEnd => ({ line: "TR", mo: "M1", component, finish, holdStage: "Welding", ...more });

describe("R035: an order's one expected finish", () => {
  it("is the day its last component is through, by the component that sets it", () => {
    const e = orderEnds([part("Tank", "2030-01-04"), part("Core", "2030-01-02", { holdStage: "Cutting" }), part("Tank", "2030-02-01", { mo: "m2" })]);
    expect(e.get(endKey("TR", "m1"))).toEqual({ day: "2030-01-04", component: "Tank", at: "Welding", unknown: [] });
    expect(e.get(endKey("TR", "M2"))!.day).toBe("2030-02-01");
    expect(endSays(e.get(endKey("TR", "M1")))).toBe(formatDayShort("2030-01-04"));
  });
  it("with a component that cannot be dated it is the soonest it can be, and says so", () => {
    const e = orderEnds([part("Tank", "2030-01-04"), part("Mono Box", null)]).get("TR|M1")!;
    expect(e).toMatchObject({ day: "2030-01-04", unknown: [{ component: "Mono Box", at: "Welding" }] });
    expect([endSays(e), expectedSays(e)]).toEqual([`Not before ${formatDayShort("2030-01-04")}`, `Not before ${formatDayShort("2030-01-04")}`]);
    expect(expectedSays({ ...e, unknown: [] })).toBe(`Expected ${formatDayShort("2030-01-04")}`);
  });
  it("with none that can be dated it is not known", () => {
    expect(endSays(orderEnds([part("Tank", null)]).get("TR|M1"))).toBe("Not known yet");
    expect([endSays(null), endSays(undefined), lastEnd([])]).toEqual(["Not known yet", "Not known yet", null]);
  });
});

describe("R015: what will be late", () => {
  const order = (more: Partial<DueOrder> = {}): DueOrder => ({ line: "TR", mo: "M1", open: true, due: "2030-01-03", atRisk: false, ...more });
  const ends = orderEnds([part("Tank", "2030-01-04"), part("BODY", "2030-01-04", { line: "MB", mo: "B1" })]);
  it("a transformer order expected after its due day, however far, by the day every page says", () => {
    expect([...willBeLate([order()], ends).TR]).toEqual([["M1", "2030-01-04"]]);
    expect(willBeLate([order({ due: "2030-01-04" })], ends).TR.size).toBe(0);
  });
  it("never one that is late or finished, has no due day, or no expected finish", () => {
    expect(willBeLate([order({ open: false }), order({ due: null }), order({ mo: "M9" })], ends).TR.size).toBe(0);
  });
  it("a meter box or a panel only when its day is near", () => {
    const box = { line: "MB", mo: "B1" } as const;
    expect([willBeLate([order(box)], ends).MB.size, willBeLate([order({ ...box, atRisk: true })], ends).MB.size]).toEqual([0, 1]);
  });
});
