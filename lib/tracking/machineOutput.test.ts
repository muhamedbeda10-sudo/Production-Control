import { describe, expect, it } from "vitest";
import { machineOf, machineOutput, machineOutputChoices } from "./machineOutput";
import type { LogEntry } from "./recordingLog";

// Machine output (#454): a machine's pieces per part over a period, from the Log's rows as the papers wrote them.
const row = (o: Partial<LogEntry>): LogEntry => ({
  id: 1, day: "2026-12-08", shift: "Day", stage: "Cutting", machine: "Bodor 1", fg: "TX-14006", part: "Core", partsNo: "3", qty: 10,
  mo: "", bom: "", note: "", line: "TR", placed: "", placedOk: true, placedMo: "", origin: "app", by: null, at: null, source: "",
  recording: null, changed: false, voided: null, ...o,
});

const rows = [
  row({}),
  row({ day: "2026-12-07", qty: 6 }),
  row({ part: "Tank", partsNo: "4", qty: 5, fg: "FG-10017" }),
  row({ machine: "Punch 3", line: "LV", fg: "FG-SUSA", part: "Skid base", partsNo: "", qty: 2 }),
  row({ machine: "", stage: "Painting", part: "Tank", qty: 7 }),
  row({ qty: 99, voided: { at: "x", by: null, reason: "typo" } }),
  row({ qty: null }),
  row({ day: "", qty: 4 }),
  row({ day: "2026-12-01", qty: 50 }),
];

describe("machineOutput", () => {
  const view = machineOutput(rows, { from: "2026-12-06", to: "2026-12-08" });

  it("sums each machine's parts in the period, voided / blank / undated rows left out", () => {
    const bodor = view.machines.find((m) => m.machine === "Bodor 1")!;
    expect(bodor).toMatchObject({ shop: "TR", pieces: 21, rows: 3, days: 2, shifts: 2 });
    expect(bodor.parts.map((p) => [p.part, p.partsNo, p.pieces, p.days])).toEqual([["Core", "3", 16, 2], ["Tank", "4", 5, 1]]);
    expect(bodor.parts[0].fgs).toEqual(["TX-14006"]);
    expect(view).toMatchObject({ pieces: 30, parts: 4, days: 2 });
  });

  it("keeps LV and MB under the box shop, and a stage with no machine as its own", () => {
    expect(view.machines.map((m) => [m.shop, m.machine])).toEqual([["TR", "Bodor 1"], ["TR", "Painting (no machine)"], ["LV", "Punch 3"]]);
    expect(machineOf({ machine: " ", stage: "Welding" })).toBe("Welding (no machine)");
  });

  it("filters by line, machine and stage, and a search narrows to the parts that hit", () => {
    expect(machineOutput(rows, { from: null, to: null, line: "LV" }).machines.map((m) => m.machine)).toEqual(["Punch 3"]);
    expect(machineOutput(rows, { from: null, to: null, stage: "Painting" }).pieces).toBe(7);
    const tank = machineOutput(rows, { from: "2026-12-06", to: "2026-12-08", q: "fg-10017" });
    expect(tank).toMatchObject({ pieces: 5, parts: 1, days: 1 });
    expect(machineOutput(rows, { from: "2026-12-06", to: "2026-12-08", q: "bodor" }).pieces).toBe(21);
  });

  it("offers the machines and stages of a line", () => {
    expect(machineOutputChoices(rows, "TR")).toEqual({ machines: ["Bodor 1", "Painting (no machine)"], stages: ["Cutting", "Painting"] });
  });
});
