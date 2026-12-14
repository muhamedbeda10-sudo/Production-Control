import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ENG, type TrackInputs } from "./engine";
import { fromRows, toRows } from "./inputs";
import { cellOf, colLetters, daySerial, inputsFromSheet } from "./sheetInputs";

// The planning sheet's inputs as read on 09-12 (report day Tue 08-12-2026), and the numbers the sheet itself showed
// for them on its Daily Report and Dashboard that day (read from the sheet, cell by cell: 0 differences).
const fixture = (): TrackInputs =>
  JSON.parse(gunzipSync(readFileSync(new URL("../../tests/fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url))).toString("utf8"));
// a linked figure's shown text (a number when it is one)
const label = (v: unknown) => {
  if (typeof v !== "string") return v;
  const t = /^=HYPERLINK\(".*?",\s*"(.*)"\)$/.exec(v)?.[1];
  return t === undefined ? v : /^\d+$/.test(t) ? Number(t) : t;
};

describe("tracking inputs: stored as rows and back", () => {
  it("gives back the very inputs it was given, every tab in its order", () => {
    const inp = fixture();
    const { meta, rows } = toRows(inp);
    expect(rows.length).toBeGreaterThan(19_000);
    // rows in any order come back in each tab's order
    expect(fromRows(meta, [...rows].reverse(), inp.settings)).toEqual(inp);
  });

  it("ADR 0085: no FG Transfer or Remarks input; an old export's transfer row changes nothing", () => {
    const inp = fixture();
    expect(toRows(inp).rows.some((r) => ["fgt", "rem"].includes(r.tab as string))).toBe(false);
    const rd = 46364, shift = "Shift: Day + Night";
    const was = ENG.computeAll({ ...inp, rd, shift }).result.orders;
    const mo = was.find((o) => o.status === "In Progress")!;
    // a transfer of the whole order, as the sheet's FG Transfer tab held it: not an input any more, not Completed by it
    const stale = { ...inp, rd, shift, fgt: [[rd, mo.mo, mo.plannedQty]], rem: [["x"]] } as TrackInputs;
    const now = ENG.computeAll(stale).result.orders;
    expect(now).toEqual(was);
    expect(now.some((o) => "fgTransferred" in o || "fgToTransfer" in o)).toBe(false);
  });

  it("the engine computes the same report from the stored rows", () => {
    const inp = fixture();
    const { meta, rows } = toRows(inp);
    expect(JSON.stringify(ENG.computeAll(fromRows(meta, rows, inp.settings)))).toBe(JSON.stringify(ENG.computeAll(inp)));
  });
});

describe("tracking engine: the figures of Tue 08-12-2026 (the planning sheet showed the same on its last day)", () => {
  const out = ENG.computeAll(fixture());

  it("summary by line = the sheet's Daily Report (open, completed, in progress, delayed, qty, done)", () => {
    const s = (out.dr.summary as number[][]).map((r) => r.slice(0, 6));
    expect(s).toEqual([
      [72, 64, 38, 34, 1359, 796], // TX (the sheet: 43 in progress, 29 delayed; ADR 0049 moved them; 796 done as the sheet, ADR 0081)
      [14, 11, 14, 0, 224, 51], // USS
      [2, 0, 2, 0, 30, 0], // PSS
      [6, 0, 6, 0, 12000, 647], // MB
      [94, 75, 60, 34, 13613, 1494], // total
    ]);
  });

  it("TX departments = the sheet's Daily Report rows (units from KEY parts + loose pcs, target 23)", () => {
    const rows = (out.dr.body as unknown[][]).filter((r) => r[0] === "KA").slice(0, 6).map((r) => r.slice(1, 11).map(label));
    expect(rows).toEqual([
      ["Cutting", "21 units + 54 pcs", "23 units + 71 pcs", "168 pcs", "6 units + 32 pcs", 0, "72 pcs", "-", 23, "36%"],
      ["Bending", "21 units + 54 pcs", "23 units + 71 pcs", "168 pcs", "6 units + 32 pcs", 0, "72 pcs", "-", 23, "36%"],
      ["Welding", 23, 7, 17, 7, 3, 43, 23, 23, "64%"],
      ["Shot Blasting", 24, 13, 14, 11, 0, 36, "-", 23, "61%"],
      ["Painting", 0, 20, 28, 14, 0, 7, "-", 23, "46%"],
      ["Delivery", 21, 35, 35, 24, 8, 11, "-", 23, "79%"],
    ]);
  });

  it("Dashboard headline per line = Planned, Done, Remaining, Achievement, Delayed", () => {
    const tiles = (out.dash.blocks as [number, number, unknown[][]][]).slice(0, 3).map((b) => b[2][1].filter((v) => v !== ""));
    // Achievement: D221 counts every stage (the sheet read 67 % / 20 % / 12 %); TX Delayed: ADR 0049 (the sheet read 29:
    // forgotten weeks are Delayed); TX Done and Remaining as the sheet (ADR 0081: records with no MO fill in plan order)
    expect(tiles).toEqual([[1359, 796, 563, "69%", 34], [254, 51, 203, "23%", 0], [12000, 647, 11353, "29%", 0]]);
  });

  it("the engine's own consistency checks pass", () => {
    expect(out.check.length).toBeGreaterThan(0);
    expect(JSON.stringify(out.check)).not.toMatch(/FAIL/);
  });
});

describe("reading the sheet's cells as the engine does (Code.gs readInputs_)", () => {
  it("a date-formatted number becomes its whole-day serial; a plain number stays", () => {
    expect(cellOf(46364.75, "08-12-2026")).toBe(46364);
    expect(cellOf(46364, "Tue 08-Dec-2026")).toBe(46364);
    expect(cellOf(1359, "1,359")).toBe(1359);
    expect(cellOf(0.67, "67%")).toBe(0.67);
    expect(cellOf(undefined, undefined)).toBe("");
    expect(cellOf("MO 1", "MO 1")).toBe("MO 1");
  });

  it("a day written as text is read like daySerial_", () => {
    expect(daySerial("Tue 08-Dec-2026")).toBe(46364);
    expect(daySerial("08-12-2026")).toBe(46364);
    expect(daySerial(46364.9)).toBe(46364);
    expect(daySerial("no date")).toBe("");
  });

  it("column letters", () => {
    expect([0, 25, 26, 55].map(colLetters)).toEqual(["A", "Z", "AA", "BD"]);
  });

  it("Log columns come in the engine's order; Calc drops blank rows and reads a column letter as its index", () => {
    const tabs = {
      log: { raw: [[46364, "Day", "Cutting", "B4-09", "MO-1", "BOM-1", "FG-1", "Tank", 3, 5, "n"]], shown: [["08-12-2026"]] },
      calc: { raw: [["k", 1, 2, "C", 0, 0, 0, 0], ["", 1, 2, "D", 0, 0, 0, 0]], shown: [] },
    };
    const inp = inputsFromSheet(tabs, { rd: "Tue 08-Dec-2026", shift: "Shift: Day", mtrA1: "#REF!" });
    expect(inp.log[0]).toEqual([46364, "Day", "Cutting", "B4-09", "FG-1", "Tank", 5, "n", 3, "MO-1", "BOM-1"]);
    expect(inp.calc).toEqual([["k", 1, 2, 2, 0, 0, 0, 0]]);
    expect(inp.rd).toBe(46364);
    expect(inp.mtrError).toBe(true);
    expect(inp.plans.TX).toEqual([]);
  });
});
