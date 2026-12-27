import { describe, expect, it } from "vitest";
import type { LogEntry } from "./recordingLog";
import { rowSays, rowsNamed } from "./rowFilter";

const e = (over: Partial<LogEntry>) => ({ id: 1, day: "2026-01-02", shift: "Day", stage: "Cutting", machine: "Saw", fg: "FG-1", bom: "B1", part: "BODY", partsNo: "3", qty: 4, mo: "MO/1", placed: "", source: "", note: "", line: "MB", recording: null, voided: null, ...over }) as LogEntry;

describe("the rows an address names", () => {
  const rows = [e({}), e({ id: 2, shift: "Night", stage: "Welding" }), e({ id: 3, line: "TR", part: "Tank" }), e({ id: 4, voided: { at: "", by: "", reason: "" } as never }), e({ id: 5, extra: "Repair" as never, recording: 9 })];
  const ids = (w: Parameters<typeof rowsNamed>[1]) => rowsNamed(rows, w).map((x) => x.id);
  it("by stage, line, shift, kind and paper, the voided ones aside", () => {
    expect(ids({})).toEqual([1, 2, 3, 5]);
    expect(ids({ output: "Cutting", lineOf: "MB" })).toEqual([1, 5]);
    expect(ids({ shift: "night" })).toEqual([2]);
    expect(ids({ kind: "extra" })).toEqual([5]);
    expect(ids({ paper: "9" })).toEqual([5]);
  });
  it("finds a part by the name on the screen as by its key", () => {
    expect(rowSays(e({}), "box ASSY")).toBe(true);
    expect(rowSays(e({}), "body")).toBe(true);
    expect(rowSays(e({}), "tank")).toBe(false);
  });
});
