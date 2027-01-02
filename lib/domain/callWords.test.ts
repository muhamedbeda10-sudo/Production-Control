import { describe, expect, it } from "vitest";
import { askTitle, byStation, callsMessage, callsTitle, firstOf, restSays } from "./callWords";
import type { CallGroup, CallNeed, CallRow, CallTo } from "./orderCalls";

// #1463, made-up orders.
const row = (daysLate: number, x: Partial<CallRow> = {}): CallRow => ({ mo: `MO${daysLate}`, bom: `B${daysLate}`, line: "TR", daysLate, need: { part: "Tank", does: "cut 3", more: 0 } satisfies CallNeed, ...x }) as CallRow;
const group = (to: CallTo, rows: CallRow[]): CallGroup => ({ to, title: "", rows, units: 0 });

describe("Orders' first page, in words", () => {
  it("says where most of the late orders stand", () => {
    expect(callsTitle([group("Cut", [row(9), row(1)]), group("start", [row(1)])])).toBe("2 of the 3 late orders wait for cutting");
    expect(callsTitle([group("Painting", [row(1)]), group("made", [row(1)])])).toBe("1 of the 2 late orders waits for painting");
    expect(callsTitle([group("start", [row(1), row(2)])])).toBe("All 2 late orders are not started");
    expect(callsTitle([group("made", [row(1)])])).toBe("One order is late, and is made and waits for Area 2");
    expect(callsTitle([])).toBe("No order is late");
  });
  it("puts the stations in the order the work goes through them", () => expect(byStation([group("Painting", []), group("hold", []), group("Cut", []), group("start", [])]).map((g) => g.to)).toEqual(["start", "Cut", "Painting", "hold"]));
  it("asks first for what is over a week late, and for the first eight where nothing is", () => {
    const g = group("Cut", [row(20), row(8), row(7), row(1)]), a = firstOf(g), short = firstOf(group("Cut", Array.from({ length: 10 }, () => row(1))));
    expect([a.first.length, a.rest.length, a.long]).toEqual([2, 2, true]);
    expect([short.first.length, short.rest.length, short.long]).toEqual([8, 2, false]);
    expect(askTitle(g, 2, true)).toBe("Ask cutting for these 2 first, over a week late");
    expect(askTitle(g, 4, false)).toBe("Ask cutting for these 4");
    expect(askTitle(group("start", [row(1)]), 1, false)).toBe("Start this one, or move its date");
  });
  it("counts what stands behind the press by line", () => {
    expect(restSays([row(1, { line: "MB" }), row(1, { line: "MB" }), row(1)])).toBe("1 day late: 2 meter box orders, 1 transformer order");
    expect(restSays([row(5), row(1)])).toBe("up to 5 days late: 2 transformer orders");
  });
  it("writes the list an order a line", () => expect(callsMessage(group("Cut", []), [row(9), row(1, { bom: "", need: { part: "", does: "Nothing cut yet", more: 0 } }), row(2, { need: { part: "Tank", does: "cut part 3", more: 2 } })], "2027-01-01").split("\n").slice(1)).toEqual([
    "B9 (MO9). Tank: cut 3. 9 days late", "MO1. Nothing cut yet. 1 day late", "B2 (MO2). Tank: cut part 3, and 2 more components. 2 days late"]));
});
