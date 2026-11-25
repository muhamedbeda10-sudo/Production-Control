import { describe, expect, it } from "vitest";
import { canEditOrder, lowerQtyWarning, weeklyRegistryRows } from "./registryView";

describe("weeklyRegistryRows", () => {
  const order = (mo: string, item: string) => ({ mo, bom: "B1", soi: "S1", description: "1000 KVA", item, requiredQty: 4, targetQty: 3, remark: null });
  it("lays each order line's promises on the week's six days, from the plan's first day", () => {
    const rows = weeklyRegistryRows(
      [order("MO/1", "TN"), order("MO/1", "CB"), order("MO/2", "TN")],
      [
        { mo: "MO/1", item: "TN", ovenDateISO: "2026-11-28", qty: 2 },
        { mo: "MO/1", item: "TN", ovenDateISO: "2026-11-30", qty: 1 },
        { mo: "MO/1", item: "TN", ovenDateISO: "2026-11-28", qty: 1 },
        { mo: "MO/2", item: "TN", ovenDateISO: "2026-12-05", qty: 9 }, // the 8th day: outside the week
      ],
      "2026-11-28",
    );
    expect(rows.map((r) => [r.key, r.days])).toEqual([
      ["MO/1|TN", [3, 0, 1, 0, 0, 0]],
      ["MO/1|CB", [0, 0, 0, 0, 0, 0]],
      ["MO/2|TN", [0, 0, 0, 0, 0, 0]],
    ]);
    expect(rows[0]).toMatchObject({ mo: "MO/1", bom: "B1", required: 4, target: 3 });
  });
});

describe("Edit order — who may open it, and the lower-quantity question", () => {
  const none = { all: false, qty: false, specs: false, components: false, odoo: false };
  it("opens for whoever holds any part of the form", () => {
    expect(canEditOrder(none)).toBe(false);
    for (const k of Object.keys(none)) expect(canEditOrder({ ...none, [k]: true }), k).toBe(true);
  });

  it("asks only when more is already recorded than the new Required quantity", () => {
    const label = (d: string) => `the ${d} stage`;
    expect(lowerQtyWarning(6, { qty: 9, item: "TN", dept: "Welding" }, label)).toBe("9 × TN are already recorded at the Welding stage — more than the 6 required. The tracker will show them held to 6.");
    expect(lowerQtyWarning(9, { qty: 9, item: "TN", dept: "Welding" }, label)).toBeNull();
    expect(lowerQtyWarning(0, null, label)).toBeNull();
  });
});

