import { describe, expect, it } from "vitest";
import { followCounts, followRows } from "./orderFollow";
import type { FinishedRow } from "./ordersNow";

type In = Parameters<typeof followRows>[0];
const open = (mo: string, x: Partial<In["open"][number]> = {}): In["open"][number] => ({ line: "TR", mo, bom: "B", soi: "S", customer: "", type: "", left: 3, due: "2026-12-20", daysLate: null, expected: null, group: "rest", held: "Welding", holds: "2 to weld", ...x });
const done = (mo: string, madeOn: string | null): FinishedRow => ({ key: mo, line: "MB", mo, bom: "", soi: "", customer: "", type: "", months: [], units: 4, due: null, kind: "made", here: 0, madeOn, handedOn: null, closing: "none" });
const read = (x: Partial<In>) => followRows({ from: "2026-12-24", to: "2026-12-26", open: [], finished: [], work: new Map(), first: null, lastPaper: new Map(), stopped: new Set(), ...x });

describe("the orders followed over a period (#1362)", () => {
  it("one row an order: what was worked on it, and what it needs next", () => {
    const [a] = read({ open: [open("a-1"), open("A-1")], work: new Map([["A-1", [{ stage: "Welding", machine: "R1", pieces: 5 }, { stage: "Cutting", machine: "", pieces: 2 }, { stage: "Welding", machine: "R2", pieces: 1 }]]]) });
    expect(a).toMatchObject({ mo: "a-1", pieces: 8, stages: ["Welding", "Cutting"], left: 3, next: "Welding", holds: "2 to weld", finished: false });
    expect(read({ open: [open("a-1"), open("A-1")] })).toHaveLength(1);
  });
  it("two orders on one row have the last paper of either", () => {
    expect(read({ open: [open("5 + 6")], lastPaper: new Map([["5", "2026-12-20"], ["6", "2026-12-24"]]) })[0].lastPaper).toBe("2026-12-24");
  });
  it("one all made and late to be handed over is late still, and finished in the period if it was made in it", () => {
    const late = open("1", { left: 0, group: "late", daysLate: 4 });
    expect(read({ open: [late] })).toMatchObject([{ daysLate: 4, finished: false, left: 0 }]);
    expect(read({ open: [late], finished: [done("1", "2026-12-25")] })).toMatchObject([{ daysLate: 4, finished: true }]);
  });
  it("one made on the first day the app holds was made then or before: finished on no day of the period", () => {
    expect(read({ finished: [done("1", "2026-12-24")], first: "2026-12-24" })).toEqual([]);
  });
  it("finished = all made on a day of the period: not before it, not on a day nobody knows, and not one still short", () => {
    const rows = read({ finished: [done("1", "2026-12-24"), done("2", "2026-12-23"), done("3", null)], open: [open("4", { left: 0 })] });
    expect(rows).toMatchObject([{ mo: "1", finished: true, stopped: false, left: 0, next: "" }]);
  });
  it("an order made before the period that papers of the period still went on is worked on, and not finished again", () => {
    expect(read({ finished: [done("2", "2026-12-20")], work: new Map([["2", [{ stage: "Painting", machine: "", pieces: 4 }]]]) })).toMatchObject([{ mo: "2", pieces: 4, finished: false, left: 0 }]);
  });
  it("late, will be late and stopped are the other pages' words, and are counted apart; the late stand first", () => {
    const rows = read({ open: [open("1", { group: "soon", expected: "2026-12-30" }), open("2", { group: "late", daysLate: 6, expected: "2027-01-02" }), open("3", { expected: "2026-12-19" })], stopped: new Set(["3"]), work: new Map([["1", [{ stage: "Cutting", machine: "", pieces: 1 }]]]) });
    expect(rows.map((r) => [r.mo, r.lateOn, r.daysLate, r.stopped])).toEqual([["2", null, 6, false], ["1", "2026-12-30", null, false], ["3", null, null, true]]);
    expect(followCounts(rows)).toEqual({ worked: 1, finished: 0, stopped: 1, late: 1, willBeLate: 1 });
  });
});
