import { describe, expect, it } from "vitest";
import { NO_SETTINGS } from "./engine/inputs/tables";
import { fixOptions, fixPicks, type LogFix } from "./recordingLog";

// The Log's Fix form's lists (#904): the row's BoM's parts first, then its line's; the line's orders first, sorted.
const header = ["Line", "Model", "Component", "Part #", "Name", "Pcs", "Lib names", "Confidence", "Source", "Bent", "Bent why", "Key", "Group"];
const inp = {
  settings: { ...NO_SETTINGS, machines: ["Laser 2", "Laser 1"], txParts: ["Tank", "Cover"], perUnit: [{ line: "MB", part: "Body", perUnit: 1 }, { line: "USS", part: "Frame", perUnit: 1 }] },
  pmap: [header, ["MB", "DMB-01", "Body", 1, "HNG COV", 3], ["MB", "DMB-01", "Body", 2, "Glass holder", 2], ["MB", "SMB-02", "Door", 1, "Main door", 1], ["TX", "14006E17M17", "Tank", 1, "Fin", 20]],
};
const orders = [
  { mo: "PF01/MO/48646", bom: "14006E17M17", fg: "FG-14006", line: "TR" as const },
  { mo: "PF01/MO/1200", bom: "DMB-01", fg: "FG-DMB", line: "MB" as const },
  { mo: "PF01/MO/900", bom: "DMB-01", fg: "FG-DMB", line: "MB" as const },
];
const fix: LogFix = { day: "2026-12-15", shift: "Day", stage: "Cutting", machine: "Laser 1", fg: "FG-DMB", part: "HNG COV", qty: 855, mo: "", bom: "DMB-01" };

describe("fixOptions", () => {
  const p = fixPicks(inp, orders);
  const o = fixOptions(p, fix, "MB");
  it("lists the row's BoM's parts first, then the rest of its line's", () => {
    expect(o.part.map((x) => [x.value, x.group])).toEqual([
      ["Body", "This BoM · DMB-01"], ["Glass holder", "This BoM · DMB-01"], ["HNG COV", "This BoM · DMB-01"],
      ["Door", "Meter Boxes parts"], ["Main door", "Meter Boxes parts"],
    ]);
  });
  it("a panel project counted by its cutting programs offers them first, at Cutting alone", () => {
    const programs = [["B-002", 2], ["A-001", 1]].map(([name, no]) => ({ fg: "FG-DMB", no: no as number, name: name as string, also: "", thickness: null, minutes: null, machine: "", fromDay: "" }));
    const q = fixPicks({ ...inp, settings: { ...inp.settings, programs } }, orders), of = (x: Partial<LogFix>) => fixOptions(q, { ...fix, ...x }, "MB").part.filter((y) => y.group === "Cutting programs").map((y) => y.value);
    expect([of({}), of({ fg: "", bom: "", mo: "PF01/MO/900" }), of({ stage: "Bending" })]).toEqual([["A-001", "B-002"], ["A-001", "B-002"], []]);
  });
  it("lists the line's MOs first, sorted by number, each with its FG", () => {
    expect(o.mo.map((x) => x.value)).toEqual(["", "PF01/MO/900", "PF01/MO/1200", "PF01/MO/48646"]);
    expect(o.mo[1]).toMatchObject({ group: "Meter Boxes", hint: "FG-DMB · DMB-01" });
  });
  it("keeps a value the lists do not hold, and sorts the machines", () => {
    expect(fixOptions(p, { ...fix, part: "Odd part" }, "MB").part[0]).toEqual({ value: "Odd part", label: "Odd part", group: "This row" });
    expect(o.machine.map((x) => x.value)).toEqual(["", "Laser 1", "Laser 2"]);
  });
  it("falls back to the line's parts when the BoM has no map (TR)", () => {
    expect(fixOptions(p, { ...fix, bom: "NOMAP", fg: "" }, "TR").part.map((x) => x.value)).toEqual(["HNG COV", "Cover", "Fin", "Tank"]); // the row's own first
  });
});
