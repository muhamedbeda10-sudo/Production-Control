import { describe, expect, it } from "vitest";
import { FormulaError, readFormula, serialOfDay, workFormula, writeFormula, type Cell, type Place } from "./sheetFormula";

const MADE: Cell[] = [10, 20, null, 5, "none"], LINE: Cell[] = ["TR", "LV", "TR", "MB", "TR"];
const place: Place = {
  column: (sheet, head) => {
    const cells = ({ Made: MADE, Line: LINE } as Record<string, Cell[]>)[head], letter = head === "Made" ? "B" : "A";
    if (!cells || (sheet && sheet !== "Data")) return null;
    return sheet ? { whole: true, cells: () => cells, at: `'Data'!$${letter}$2:$${letter}$6` } : { whole: false, cell: () => cells[1], at: `${letter}3` };
  },
  pick: (_, name) => (name === "Pick" ? { cell: () => "TR", at: "$B$1" } : null),
};
const works = (f: string) => workFormula(readFormula(f), place), writes = (f: string) => writeFormula(readFormula(f), place);

describe("a formula of a made file", () => {
  it("is written over cells of the file", () => {
    expect(writes("=[Made]/2")).toBe("B3/2");
    expect(writes("SUMIFS([Data!Made]; [Data!Line]; {Pick})")).toBe("SUMIFS('Data'!$B$2:$B$6,'Data'!$A$2:$A$6,$B$1)");
    expect(writes('IF([Made]>=10%,"a ""b""","")')).toBe('IF(B3>=10%,"a ""b""","")');
  });
  it("keeps its brackets where they matter", () => {
    expect(writes("(1+2)*3")).toBe("(1+2)*3");
    expect(writes("8-(3-2)")).toBe("8-(3-2)");
    expect(writes("8/(4/2)")).toBe("8/(4/2)");
    expect(writes("1+2*3")).toBe("1+2*3");
    expect(works("-2^2")).toBe(4); // as Excel, not as maths
  });
  it("is worked out as Excel does", () => {
    expect(works("SUM([Data!Made])")).toBe(35);
    expect(works("AVERAGE([Data!Made])")).toBeCloseTo(35 / 3);
    expect(works("SUMIFS([Data!Made],[Data!Line],{Pick})")).toBe(10);
    expect(works('COUNTIF([Data!Made],">5")')).toBe(2);
    expect(works('COUNTIF([Data!Line],"T*")')).toBe(3);
    expect(works('INDEX([Data!Made],MATCH("mb",[Data!Line],0))')).toBe(5);
    expect(works("ROUND(-2.5,0)")).toBe(-3);
    expect(works("MOD(-3,5)")).toBe(2);
    expect(works('IFERROR(1/0,"none")')).toBe("none");
    expect(works("RANK([Made],[Data!Made])")).toBe(1);
    expect(works("YEAR(DATE(2026,12,8))")).toBe(2026);
    expect(serialOfDay("2026-12-08")).toBe(works("DATE(2026,12,8)"));
  });
  it("refuses what would show an error, and says why", () => {
    expect(() => works("1/0")).toThrow(/division by zero/);
    expect(() => works('MATCH("x",[Data!Line],0)')).toThrow(/nothing found/);
    expect(() => works("[Data!Made]*2")).toThrow(/whole column/);
    expect(() => works("[Nothing]")).toThrow(/no column \[Nothing\]/);
    expect(() => works("{Nothing}")).toThrow(/no cell \{Nothing\}/);
  });
  it("reaches nothing outside the file", () => {
    for (const f of ['WEBSERVICE("http://x")', 'INDIRECT("A1")', 'HYPERLINK("http://x","y")', "A1+1", "'[other.xlsx]S'!A1", "cmd|'/c calc'!A0", "SUM(1", "1 2", "", "SUM()"]) expect(() => readFormula(f), f).toThrow(FormulaError);
  });
});
