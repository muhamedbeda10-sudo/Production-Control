import { describe, expect, it } from "vitest";
import { ITEMS, type Item } from "@/lib/domain/constants";
import { lateFirst, paintedNotOnMtr } from "./paintedNotOnMtr";

const none = { cut: 0, weld: 0, paint: 0, shp: 0, delivered: 0, osp: 0, excluded: false, eligible: true };
const row = (mo: string, on: Partial<Record<Item, Partial<typeof none>>>) => ({ mo, bom: "B", items: Object.fromEntries(ITEMS.map((i) => [i, { ...none, ...on[i] }])) as Record<Item, typeof none> });

describe("paintedNotOnMtr", () => {
  it("counts painted less delivered per component, the biggest order first", () => {
    const got = paintedNotOnMtr([row("A", { TN: { paint: 5, delivered: 3 } }), row("B", { TC: { paint: 4 }, TN: { paint: 9, delivered: 1 } })], (mo) => (mo === "A" ? 6 : null));
    expect(got).toEqual([
      { mo: "B", bom: "B", parts: [{ item: "TN", qty: 8 }, { item: "TC", qty: 4 }], pieces: 12, daysLate: null },
      { mo: "A", bom: "B", parts: [{ item: "TN", qty: 2 }], pieces: 2, daysLate: 6 },
    ]);
  });
  it("reads the core frame at blasting: it is never painted", () => {
    expect(paintedNotOnMtr([row("A", { CF: { shp: 8, delivered: 1 } })], () => null)[0].parts).toEqual([{ item: "CF", qty: 7 }]);
  });
  it("leaves out what the MTR took in full or ahead, and a component the order does not need", () => {
    expect(paintedNotOnMtr([row("A", { TN: { paint: 3, delivered: 3 }, TC: { paint: 1, delivered: 2 }, AR: { paint: 4, eligible: false }, CB: { paint: 4, excluded: true } })], () => null)).toEqual([]);
  });
  it("puts the latest first, then the biggest", () => {
    const o = (mo: string, daysLate: number | null, pieces: number) => ({ mo, bom: "B", parts: [], pieces, daysLate });
    expect(lateFirst([o("A", null, 9), o("B", 2, 1), o("C", 0, 1), o("D", 2, 5)]).map((x) => x.mo)).toEqual(["D", "B", "C", "A"]);
  });
});
