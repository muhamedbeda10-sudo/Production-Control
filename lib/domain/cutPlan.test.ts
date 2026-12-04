import { describe, expect, it } from "vitest";
import { actualsPayload, completeUnits, dailyLogDelta, lineState, planDayISO, planLines, planMachineCode, sheetLabel } from "./cutPlan";

describe("plan days", () => {
  const near = new Date(Date.UTC(2026, 11, 3));
  it("reads the day the plan names, in the year nearest the import", () => {
    expect(planDayISO("07-Dec Mon", near)).toBe("2026-12-07");
    expect(planDayISO("02-Jan Sat", near)).toBe("2027-01-02");
    expect(planDayISO("28-Nov Sat", near)).toBe("2026-11-28");
  });
  it("refuses what is not a day", () => {
    expect(planDayISO("Total", near)).toBeNull();
    expect(planDayISO("31-Feb Mon", near)).toBeNull();
    expect(planDayISO("", near)).toBeNull();
  });
});

describe("plan lines", () => {
  const near = new Date(Date.UTC(2026, 11, 3));
  it("takes sheet parts, profiles and fins, each on its day and machine", () => {
    const { lines, skipped } = planLines({
      path: "90_Plans/x/Cutting_Plan_TX_a.xlsx", name: "a", days: ["07-Dec Mon"],
      bodor: [
        { Day: "07-Dec Mon", Machine: "bod1", Material: "ST37", "Thk (mm)": 3, "Sheet size": "1500 x 3000", "Model (BOM)": "12007E17M15", MO: "MO/1", Assy: "tn", Part: "022-01", "Part size (mm)": "900 x 400", Units: 10, "Qty (pcs)": 20, Sheets: 2.5, Note: "" },
        { Day: "Total", Machine: "BOD1", Part: "x", "Qty (pcs)": 3 },
        { Day: "07-Dec Mon", Machine: "BOD1", Part: "022-02", "Qty (pcs)": 0 },
      ],
      profiles: [{ Day: "07-Dec Mon", Machine: "HEG", "Model (BOM)": "M", MO: "MO/1", Assy: "TN", Part: "frame", Size: "L50", Units: 10, "Qty (pcs)": 40 }],
      fins: [{ Day: "08-Dec Tue", Machine: "FIN", "Model (BOM)": "M", MO: "MO/1", Assy: "CF", Part: "fin", Size: "1.2", Units: 10, Panels: 60 }],
    }, near);
    expect(skipped).toBe(2);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatchObject({ day: "2026-12-07", kind: "sheet", planMachine: "BOD1", item: "TN", qtyPcs: 20, sheets: 2.5, thkMm: 3 });
    expect(lines[1]).toMatchObject({ kind: "profile", planMachine: "HEG", qtyPcs: 40, sheets: null, partSize: "L50" });
    expect(lines[2]).toMatchObject({ kind: "fin", day: "2026-12-08", qtyPcs: 60 });
    expect(sheetLabel(lines[0])).toBe("3 mm · ST37 · 1500 x 3000");
  });
});

describe("plan machine code (audit C1)", () => {
  it("reads the machine names the planner writes as the library's codes", () => {
    expect(planMachineCode("Bodor 1")).toBe("BOD1");
    expect(planMachineCode("BODOR 2")).toBe("BOD2");
    expect(planMachineCode("Hegstar")).toBe("HEG");
    expect(planMachineCode("Fin machine")).toBe("FIN");
    expect(planMachineCode("Saw")).toBe("SAW");
    expect(planMachineCode(" bod1 ")).toBe("BOD1");
    expect(planMachineCode("GF")).toBe("GF");
    expect(planMachineCode("")).toBe("");
  });
  it("puts a real plan's rows on the coded machine", () => {
    const { lines } = planLines({
      path: "p", name: "p", days: ["07-Dec Mon"],
      bodor: [{ Day: "07-Dec Mon", Machine: "Bodor 2", Part: "022-01", "Qty (pcs)": 4 }],
      profiles: [{ Day: "07-Dec Mon", Machine: "Hegstar", Part: "frame", "Qty (pcs)": 2 }],
      fins: [{ Day: "07-Dec Mon", Machine: "Fin machine", Part: "fin", Panels: 6 }],
    }, new Date(Date.UTC(2026, 11, 3)));
    expect(lines.map((l) => l.planMachine)).toEqual(["BOD2", "HEG", "FIN"]);
  });
});

describe("progress", () => {
  it("names a line done, part-cut or open", () => {
    expect(lineState(10, 10)).toBe("done");
    expect(lineState(10, 12)).toBe("done");
    expect(lineState(10, 3)).toBe("part");
    expect(lineState(10, 0)).toBe("open");
  });

  it("counts an item's complete units by its scarcest part, over the plan's days", () => {
    const base = { model: "M", mo: "MO/1", item: "TN" };
    const u = completeUnits([
      { ...base, part: "a", units: 5, qtyPcs: 10, cutPcs: 10 }, // day 1: 2 a's a unit
      { ...base, part: "a", units: 5, qtyPcs: 10, cutPcs: 4 }, // day 2
      { ...base, part: "b", units: 10, qtyPcs: 10, cutPcs: 7 },
      { ...base, item: "TC", part: "c", units: 10, qtyPcs: 10, cutPcs: 10 },
    ]);
    expect(u.get("MO/1|TN")).toEqual({ model: "M", mo: "MO/1", item: "TN", planned: 10, complete: 7 });
    expect(u.get("MO/1|TC")?.complete).toBe(10);
  });

  it("adds to the Daily log only what it does not hold yet", () => {
    expect(dailyLogDelta(7, 3, "TN", "MO/1")).toBe(4);
    expect(dailyLogDelta(7, 9, "TN", "MO/1")).toBe(0);
    expect(dailyLogDelta(7, 0, "XX", "MO/1")).toBe(0);
    expect(dailyLogDelta(7, 0, "TN", "")).toBe(0);
  });
});

describe("actual cuts back to Planning", () => {
  it("gives every editable row its Daily log units, never more than planned", () => {
    const rows = [
      { model: "M", so: "S", mo: "MO/1", assy: "TN", planned_units: 10, cut_units: 0, status: "open", cut_source: "assumed", editable: true },
      { model: "M", so: "S", mo: "MO/1", assy: "TC", planned_units: 10, cut_units: 0, status: "open", cut_source: "assumed", editable: true },
      { model: "M", so: "S", mo: "MO/2", assy: "CF", planned_units: 5, cut_units: 5, status: "carried", cut_source: "actual", editable: false },
    ];
    const got = actualsPayload(rows, (mo, item) => (item === "TN" ? 12 : 4));
    expect(got).toEqual([
      { model: "M", so: "S", mo: "MO/1", assy: "TN", cut: 10 },
      { model: "M", so: "S", mo: "MO/1", assy: "TC", cut: 4 },
    ]);
  });
});
