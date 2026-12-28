import { describe, expect, it } from "vitest";
import { fixedAfter, learnedOf, papersKept, type Fixed } from "./corrections";
import { isFull, keptSaid, type KeptIn } from "./kept";
import { edited, type RowEdit } from "./records";

const row = (part: string, more = {}) => ({ stage: "Welding", part, qty: 5, date: "2030-01-05", shift: "Day", ...more });
/** The edits of a person one after the other, as the card takes them. */
function after(input: Record<string, unknown>, ...edits: RowEdit[]) {
  let now = input, fixed: Fixed[] = [];
  for (const e of edits) { const next = edited(now, e) as Record<string, unknown>; fixed = fixedAfter(fixed, now, e, next); now = next; }
  return { now, fixed, learned: learnedOf(fixed, now).map((l) => l.kept) };
}
const put = (at: number, cells: Record<string, string>): RowEdit => ({ kind: "production", at, cells });

describe("what is put right on a paper (#1427)", () => {
  it("is learned by its codes and where they stood, never by a figure, an order or a note", () => {
    const { learned } = after({ production: [row("LV cover")] }, put(0, { part: "HV cover", qty: "7", bom: "B-1", mo: "M-1", note: "x" }));
    expect(learned).toEqual([{ kind: "paper", name: "Part LV cover, Welding", words: "HV cover" }]);
  });
  it("follows its row when one above goes, keeps the first reading, and is gone when it is put back", () => {
    const input = { production: [row("Tank"), row("LV cover")] };
    const { fixed } = after(input, put(1, { part: "Top cover" }), put(1, { part: "HV cover" }), { kind: "production", at: 0, cells: null });
    expect(fixed).toEqual([{ kind: "production", at: 0, key: "part", from: "LV cover", to: "HV cover" }]);
    expect(after(input, put(1, { part: "HV cover" }), put(1, { part: "LV cover" })).fixed).toEqual([]);
    expect(after(input, put(1, { part: "HV cover" }), { kind: "production", at: 1, cells: null }).fixed).toEqual([]);
  });
  it("teaches nothing by a cell that was empty, by capitals, or by one reading that was two things", () => {
    expect(after({ production: [row("Tank", { machine: "" })] }, put(0, { machine: "M1", part: "TANK" })).learned).toEqual([]);
    expect(after({ production: [row("LV cover"), row("LV cover")] }, put(0, { part: "HV cover" }), put(1, { part: "Top cover" })).learned).toEqual([]);
    expect(after({ production: [row("LV cover"), row("LV cover")] }, put(0, { part: "HV cover" }), put(1, { part: "HV cover" })).learned).toHaveLength(1);
  });
  it("is told with a paper alone, and takes no place of the other things kept", () => {
    const paper: KeptIn = { kind: "paper", name: "Part LV cover, Welding", words: "HV cover" }, all = Array.from({ length: 60 }, () => paper);
    expect(keptSaid([paper], (s) => s)).toBe("");
    expect(papersKept([paper], (s) => s.replace("HV", "[[X]]"))).toContain("- Part LV cover, Welding: it was [[X]] cover");
    expect(papersKept([], (s) => s)).toBe("");
    expect(isFull(all, "word")).toBe(false);
    expect(isFull(all.map((k) => ({ ...k, kind: "word" as const })), "word")).toBe(true);
  });
});
