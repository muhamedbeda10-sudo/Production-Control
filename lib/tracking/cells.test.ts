import { describe, expect, it } from "vitest";
import { cellNum, cellNumber } from "./cells";

// Each mode pinned to what its readers did before they shared the helper (DEBT-15), the old line kept here.
const old = {
  // dashboard / capacityFeed / placedLog
  none: (c: unknown) => (typeof c === "number" && Number.isFinite(c) ? c : 0),
  // intake
  plain: (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : typeof x === "string" && x.trim() !== "" && Number.isFinite(Number(x)) ? Number(x) : null),
  // paperChecks (its str: undefined / null are "", else String)
  commas: (c: unknown) => (typeof c === "number" ? c : Number((c === undefined || c === null ? "" : String(c)).replace(/,/g, "")) || 0),
};
const CELLS: unknown[] = [0, 7, -3.5, 46211.479, "", " ", "12", " 7 ", "1,200", "-1,000.5", "1,2,3", "abc", "12abc", "1e3", "0x10", true, false, null, undefined];

describe("cellNumber", () => {
  it("'none' takes only finite numbers, as the engine-result readers did", () => {
    for (const c of CELLS) expect(cellNum(c)).toBe(old.none(c));
    expect(cellNumber(NaN)).toBeNull();
    expect(cellNumber(Infinity)).toBeNull();
    expect(cellNumber("12")).toBeNull();
  });
  it("'plain' takes number text too, as intake did", () => {
    for (const c of CELLS) expect(cellNumber(c, "plain")).toBe(old.plain(c));
    expect(cellNumber("1,200", "plain")).toBeNull();
  });
  it("'commas' drops thousands commas, as the paper checks did", () => {
    for (const c of CELLS) expect(cellNum(c, "commas")).toBe(old.commas(c));
    expect(cellNum("1,200", "commas")).toBe(1200);
  });
  it("'commas' makes a NaN cell 0 where the paper checks passed it on (no Log cell holds one: JSON has no NaN)", () => {
    expect(cellNum(NaN, "commas")).toBe(0);
  });
});
