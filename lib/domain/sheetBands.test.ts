import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { TOKEN_NAMES, TONE_LOOK, bandRuns, markPlan, marksFill, toneOfFill, tokenHex } from "./sheetBands";

// A sheet dressed as a table of the app: the bands over its heads and the
// tones on its cells, read against the columns the sheet has.

const cf = { label: "Core Frame", short: "CF", color: "#1baf7a", columns: ["CF · FAB", "CF · WELD"] };
const tn = { label: "Tank", short: "TN", color: "#2a78d6", columns: ["TN · FAB", "TN · WELD"] };

describe("bandRuns", () => {
  it("lays each band over its columns' places, the ungrouped ones under none", () => {
    expect(bandRuns(["BOM", "Required", "CF · FAB", "CF · WELD", "TN · FAB", "TN · WELD"], [cf, tn])).toEqual([{ from: 3, to: 4, band: cf }, { from: 5, to: 6, band: tn }]);
  });

  it("follows the columns the sheet keeps: one picked out narrows its band, one moved away splits it", () => {
    expect(bandRuns(["BOM", "CF · WELD", "TN · FAB"], [cf, tn])).toEqual([{ from: 2, to: 2, band: cf }, { from: 3, to: 3, band: tn }]);
    expect(bandRuns(["CF · FAB", "BOM", "CF · WELD"], [cf]).map((r) => [r.from, r.to])).toEqual([[1, 1], [3, 3]]);
    expect(bandRuns(["BOM"], [cf, tn])).toEqual([]);
  });

  it("gives a column to the first band that names it, and draws no band without a label", () => {
    expect(bandRuns(["A", "B"], [{ label: "One", columns: ["A"] }, { label: "Two", columns: ["A", "B"] }]).map((r) => [r.band.label, r.from, r.to])).toEqual([["One", 1, 1], ["Two", 2, 2]]);
    expect(bandRuns(["A"], [{ label: " ", columns: ["A"] }])).toEqual([]);
    expect(bandRuns(["A"], undefined)).toEqual([]);
  });
});

describe("markPlan", () => {
  it("reads a row's tone and bold and its cells' tones by their column's place", () => {
    const plan = markPlan(["BOM", "Qty", "Done"], [
      { row: 0, column: "Done", tone: "ok" },
      { row: 1, column: null, tone: "warn", bold: true },
      { row: 1, column: "Qty", tone: "bad" },
      { row: 2, column: "Gone", tone: "bad" },
      { row: -1, column: null, tone: "bad" },
    ]);
    expect([...plan.keys()]).toEqual([0, 1]);
    expect(plan.get(0)).toEqual({ tone: null, bold: false, cells: new Map([[3, "ok"]]) });
    expect(plan.get(1)).toEqual({ tone: "warn", bold: true, cells: new Map([[2, "bad"]]) });
  });

  it("says whether a mark fills a cell — a muted tone and a bold row do not", () => {
    expect(marksFill(markPlan(["A"], [{ row: 0, column: "A", tone: "muted" }, { row: 1, column: null, bold: true }]))).toBe(false);
    expect(marksFill(markPlan(["A"], [{ row: 0, column: "A", tone: "bad" }]))).toBe(true);
    expect(marksFill(markPlan(["A"], [{ row: 0, column: null, tone: "info" }]))).toBe(true);
  });
});

describe("the colours", () => {
  it("are the screen's own tokens, light theme", () => {
    const css = readFileSync(path.join(process.cwd(), "app", "globals.css"), "utf8");
    for (const name of TOKEN_NAMES) {
      // the first value a token is given is the light theme's
      const m = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css);
      expect([name, tokenHex(`var(--${name})`)]).toEqual([name, m?.[1].toLowerCase()]);
    }
  });

  it("reads a token or a hex, nothing else", () => {
    expect(tokenHex("var(--prod-3)")).toBe("#1baf7a");
    expect(tokenHex(" #1BAF7A ")).toBe("#1baf7a");
    expect(tokenHex("var(--nope)")).toBeNull();
    expect(tokenHex("red")).toBeNull();
    expect(tokenHex(null)).toBeNull();
  });

  it("knows a tone by its fill, as a made file carries it", () => {
    expect(toneOfFill(TONE_LOOK.bad.fill)).toBe("bad");
    expect(toneOfFill("FFDCEFE4")).toBe("ok");
    expect(toneOfFill("FFF2CC")).toBe("warn");
    expect(toneOfFill("f2f4f3")).toBeNull();
    expect(toneOfFill(undefined)).toBeNull();
  });
});
