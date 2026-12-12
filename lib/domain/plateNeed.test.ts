import { describe, expect, it } from "vitest";
import { plateKg, plateNeedOf, sheetSides } from "./plateNeed";

describe("#528: the plate a cutting plan needs", () => {
  it("sums the plan days' sheets to issue by material, thickness and size, the Total rows left out", () => {
    const n = plateNeedOf({
      "13-Dec Sun": [
        { machine: "Bodor 1", material: "MS HR", thk: 3, size: "1220 x 2440", issue: 4, net: 3.4 },
        { machine: "Bodor 2", material: "MS HR", thk: 5, size: "1500x3000", issue: 2, net: 1.5 },
        { machine: "Total", issue: 6, net: 4.9 },
      ],
      "14-Dec Mon": [
        { machine: "Bodor 1", material: "MS HR", thk: "3", size: "1220x2440", issue: 3, net: 2.9 },
        { machine: "Bodor 1", material: "SS", thk: 2, size: "1250 x 2500", issue: 1, net: 0.4 },
      ],
    });
    expect(n.rows.map((r) => [r.material, r.thkMm, r.size, r.sheets, r.net, r.days.length])).toEqual([
      ["MS HR", 3, "1220 x 2440", 7, 6.3, 2],
      ["MS HR", 5, "1500 x 3000", 2, 1.5, 1],
      ["SS", 2, "1250 x 2500", 1, 0.4, 1],
    ]);
    expect(n.sheets).toBe(10);
    expect(n.unweighed).toBe(0);
    expect(plateNeedOf({ a: [{ machine: "B", material: "MS", thk: 3, size: "1220×2440", issue: 1 }], b: [{ machine: "B", material: "MS", thk: 3, size: "1220 * 2440", issue: 2 }] }).rows).toHaveLength(1);
  });
  it("sums only the days asked, and counts a plate row with no sheets figure as unread", () => {
    const n = plateNeedOf({ d1: [{ machine: "B", material: "MS", thk: 3, size: "1220 x 2440", issue: 2 }], d2: [{ machine: "B", material: "MS", thk: 3, size: "1220 x 2440", issue: null }] }, new Set(["d2"]));
    expect(n.rows).toEqual([]);
    expect(n.unread).toBe(1);
  });
  it("weighs a sheet: area x thickness x density (carbon 7.85, stainless 7.93 kg/m²/mm)", () => {
    expect(plateKg("MS HR", 3, [1220, 2440], 1)).toBeCloseTo(1.22 * 2.44 * 3 * 7.85, 6);
    expect(plateKg("SS", 2, [1250, 2500], 1)).toBeCloseTo(1.25 * 2.5 * 2 * 7.93, 6);
    expect(plateKg("SS304", 1, [1000, 1000], 1)).toBeCloseTo(7.93, 6);
    expect(plateKg("Aluminium", 2, [1000, 1000], 1)).toBeCloseTo(5.4, 6);
    expect(plateKg("Aluzinc", 1, [1000, 1000], 1)).toBeCloseTo(7.85, 6);
    expect(plateNeedOf({ d: [{ machine: "Bodor 1", material: "MS", thk: 3, size: "1220 x 2440", issue: 2, net: 1 }] }).kg).toBe(Math.round(2 * 1.22 * 2.44 * 3 * 7.85));
  });
  it("keeps a sheet whose size it cannot read, unweighed and counted", () => {
    expect(sheetSides("std sheet")).toBeNull();
    const n = plateNeedOf({ d: [{ machine: "Bodor 1", material: "MS", thk: 3, size: "std sheet", issue: 2, net: 1 }] });
    expect(n.rows[0]).toMatchObject({ kg: null, sheets: 2 });
    expect(n.unweighed).toBe(1);
  });
});
