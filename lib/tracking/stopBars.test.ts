import { describe, expect, it } from "vitest";
import { stopBars } from "./stopBars";

const s = (machine: string, reason: string | null, hours: number) => ({ machine, reason, hours });
describe("the stops as bars (made-up machines)", () => {
  const rows = [s("A", "SETUP", 6), s("A", "MECH", 2), s("B", "PM", 10), s("B", "PM", 1), s("C", null, 0.5), s("D", "MECH", 0)];
  it("stands the machine that stood longest first, a cause a part, their hours the table's own", () => {
    const b = stopBars(rows, rows.map((r) => r.reason))!;
    expect(b.machines).toEqual(["B", "A", "C"]);
    expect(b.causes).toEqual([{ name: "Breakdown — mechanical", values: [0, 2, 0] }, { name: "Setup / changeover", values: [0, 6, 0] }, { name: "Planned maintenance", values: [11, 0, 0] }, { name: "Cause not written", values: [0, 0, 0.5] }]);
    expect(b.causes.flatMap((c) => c.values).reduce((x, y) => x + y, 0)).toBe(19.5);
    expect(b.title).toBe("B stood longest: 11 hours, planned maintenance");
  });
  it("keeps the causes of the whole period while the rows are filtered, and says what most of the hours are", () => {
    const b = stopBars([rows[0], rows[1], rows[4]], rows.map((r) => r.reason))!;
    expect(b.causes.map((c) => c.name)).toContain("Planned maintenance");
    expect(b.title).toBe("A stood longest: 6 of its 8 hours are setup / changeover");
  });
  it("is nothing to compare for one machine, and adds up the machines past the eighth bar", () => {
    expect(stopBars([rows[0]], ["SETUP"])).toBeNull();
    const many = stopBars(Array.from({ length: 10 }, (_, i) => s(`M${i}`, "MECH", 20 - i)), ["MECH"])!;
    expect([many.machines.length, many.machines.at(-1), many.others, many.causes[0].values.at(-1)]).toEqual([8, "Other machines", 3, 36]);
  });
});
