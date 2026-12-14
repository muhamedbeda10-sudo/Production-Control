import { describe, expect, it } from "vitest";
import { weeklyRegistryRows, filterOrderRows, type OrderRow } from "./registryView";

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

it("searches customers within the selected monthly plan and priority", () => {
  const rows = [
    { mo: "1", bom: "A", customer: "South Station", urgent: true, source: "December 2026" },
    { mo: "2", bom: "B", customer: "South Station", urgent: false, source: "December 2026" },
    { mo: "3", bom: "C", customer: "South Station", urgent: true, source: "November 2026" },
  ] as OrderRow[];
  expect(filterOrderRows(rows, { q: " station ", source: "December 2026", urgent: "yes" })).toEqual([rows[0]]);
});
