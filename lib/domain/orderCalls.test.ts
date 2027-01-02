import { describe, expect, it } from "vitest";
import type { BoardCell, BoardColumn } from "./orderBoard";
import type { OrderRow } from "./orderList";
import { formatDayShort } from "./format";
import type { OrderEnd } from "./orderEnd";
import { boxesSays, barsOf, callOf, callRow, callsOf, callTypes, holdsWords, needOf, type CallRow, type CallTo } from "./orderCalls";
import { MB_PART_LABEL } from "./boxParts";
import type { OrderPart, OrderParts } from "@/lib/tracking/engine";

// #1324, ADR 0141: the late orders by who to call, then the others in their own groups.

const COLUMNS: BoardColumn[] = [{ key: "TN", label: "Tank" }, { key: "CF", label: "Core frame" }, { key: "CB", label: "Cable box" }] as BoardColumn[];
const cell = (need: number, stages: [string, number][], holds: BoardCell["holds"] = null): BoardCell => ({ need, outside: 0, done: Math.min(...stages.map(([, n]) => n)), segments: stages.map(([stage, done]) => ({ stage, done })), holds }) as BoardCell;
const order = (mo: string, more: Partial<OrderRow> = {}): OrderRow => ({
  mo, bom: "B1", customer: "Someone", soi: "S1", kva: "500", months: ["Jan-2030"], required: 30, left: 20, due: "2030-01-31", facts: [], recovery: "", urgent: false, priority: false, noMap: false,
  held: "Cut", heldPart: "Tank", cells: { TN: cell(30, [["Cut", 27], ["Welding", 10]], "Cut") }, late: null, expected: null, after: null, ...more }) as unknown as OrderRow;
const lateFor = (daysLate: number, reason: string | null = null) => ({ moKey: `K${daysLate}`, daysLate, reason, words: "" }) as OrderRow["late"];
const part = (no: number, done: number, missing: boolean): OrderPart => ({ no, name: `P${no}`, key: true, perUnit: 1, needed: 30, done, left: 30 - done, next: 0, missing, loose: 0 });
const tankCut = (parts: OrderPart[]): Pick<OrderParts, "components"> => ({ components: [{ component: "Tank", stages: [{ stage: "Cutting", plan: 30, done: 27, left: 3, nextUnit: 28, parts, madeDay: 0, madeNight: 0 }] }] });

describe("who a late order asks for", () => {
  it("the department of the station it is held at", () => {
    expect(callOf(order("A"))).toBe("Cut");
    expect(callOf(order("A", { held: "Painting" }))).toBe("Painting");
  });
  it("the one who plans it when nothing is cut, whatever station the list names", () => {
    expect(callOf(order("A", { cells: { TN: cell(30, [["Cut", 0], ["Welding", 0]], "Cut") } }))).toBe("start");
    expect(callOf(order("A", { held: "idle" }))).toBe("start");
  });
  it("Area 2 when all is made, and whoever holds it when it is on hold", () => {
    expect(callOf(order("A", { held: "made" }))).toBe("made");
    expect(callOf(order("A", { held: "hold" }))).toBe("hold");
  });
});

describe("an order's components, a bar each", () => {
  const bars = (more: Partial<OrderRow>) => barsOf(order("A", more), "TR", COLUMNS);
  it("draws what is finished, tells one not begun from one the order does not have, and marks the one that holds it", () => {
    expect(bars({ cells: { TN: cell(30, [["Cut", 27], ["Welding", 10]], "Cut"), CF: cell(30, [["Cut", 0]]) } })).toEqual({ holdsBar: "Tank", bars: [
      { name: "Tank", short: "TN", done: 10, applies: true }, { name: "Core frame", short: "CF", done: 0, applies: true }, { name: "Cable box", short: "CB", done: 0, applies: false }] });
  });
  it("counts a unit bought outside as ready", () => {
    expect(bars({ cells: { TN: { ...cell(10, [["Cut", 10]]), outside: 20 } } }).bars[0].done).toBe(30);
    expect(bars({ cells: { TN: { ...cell(0, [["Cut", 0]]), outside: 30 } } }).bars[0]).toMatchObject({ name: "Tank, bought outside", done: 30, applies: true });
  });
  it("counts a component of several pieces a box by the boxes it is enough for", () => {
    const hinge = (done: number) => barsOf(order("A", { cells: { HNG: { ...cell(90, [["Cut", 90]]), done } } }), "MB", [{ key: "HNG", label: "Hinge cover" }]).bars[0].done;
    expect([hinge(90), hinge(44), hinge(2)]).toEqual([30, 14, 0]);
  });
  it("marks none when no component is named, and draws none for an order made whole", () => {
    expect(bars({ cells: { TN: cell(30, [["Cut", 30]]) } }).holdsBar).toBeNull();
    expect(barsOf(order("A", { cells: { whole: cell(30, [["Cut", 3]], "Cut") } }), "LV", [{ key: "whole", label: "Panel" }])).toEqual({ bars: [], holdsBar: null });
  });
  it("shortens a meter box's names to letters that differ", () => {
    const short = barsOf(order("A", { cells: { BOX: cell(1, [["Cut", 1]]) } }), "MB", Object.entries(MB_PART_LABEL).map(([key, label]) => ({ key, label }))).bars.map((b) => b.short);
    expect(short.slice(0, 8)).toEqual(["BO", "MD", "BC", "IT", "IB", "HC", "DG", "IC"]);
    expect(new Set(short).size).toBe(short.length);
  });
});

describe("the one thing to ask for (#1463)", () => {
  it("names the short parts, with what is cut only where something is", () => {
    expect(needOf(order("A"), COLUMNS, tankCut([part(1, 30, false), part(3, 27, true), part(4, 0, true)]))).toEqual({ part: "Tank", does: "cut parts 3 (27 of 30 cut) and 4", more: 0 });
    expect(needOf(order("A"), COLUMNS, tankCut([part(1, 30, false), part(3, 0, true), part(4, 0, true), part(5, 0, true)])).does).toBe("cut parts 3, 4 and 1 more");
  });
  it("counts the units, and the other components that wait at the same station", () => {
    expect(needOf(order("A"), COLUMNS)).toEqual({ part: "Tank", does: "cut 3", more: 0 });
    expect(needOf(order("A", { held: "Welding", cells: { TN: cell(30, [["Cut", 30], ["Welding", 29]], "Welding"), CB: cell(30, [["Cut", 30], ["Welding", 20]]) } }), COLUMNS)).toEqual({ part: "Tank", does: "weld 1", more: 1 });
  });
  it("says where an order with no station stands", () => expect(needOf(order("A", { held: "hold" }), COLUMNS)).toEqual({ part: "", does: "On hold", more: 0 }));
});

describe("what holds an order, in one line", () => {
  it("names the short parts with what is cut of what is needed, the third only counted", () => {
    expect(holdsWords(order("A"), COLUMNS, tankCut([part(1, 30, false), part(3, 27, true)]))).toBe("Tank: missing part 3 (27 of 30)");
    expect(holdsWords(order("A"), COLUMNS, tankCut([part(1, 30, false), part(3, 27, true), part(4, 27, true), part(5, 27, true)]))).toBe("Tank: missing parts 3 (27 of 30), 4 (27 of 30) and 1 more");
  });
  it("counts the units still to cut when no part is known to be short", () => {
    expect(holdsWords(order("A"), COLUMNS)).toBe("Tank: 3 to cut");
  });
  it("after cutting: the units that wait, the one that holds the order first", () => {
    const o = order("A", { held: "Welding", cells: { TN: cell(30, [["Cut", 30], ["Welding", 29]], "Welding"), CB: cell(30, [["Cut", 30], ["Welding", 20]]) } });
    expect(holdsWords(o, COLUMNS)).toBe("1 tank and 10 cable boxes, cut and waiting");
  });
  it("components from different stations are said apart", () => {
    const o = order("A", { held: "Welding", cells: { TN: cell(30, [["Cut", 30], ["Bending", 30], ["Welding", 22]], "Welding"), CF: cell(30, [["Cut", 30], ["Welding", 20]]) } });
    expect(holdsWords(o, COLUMNS)).toBe("8 tanks, bent and waiting; 10 core frames, cut and waiting");
  });
  it("says an order not begun, and one on hold in its own words", () => {
    expect(holdsWords(order("A", { cells: { TN: cell(30, [["Cut", 0]], "Cut") } }), COLUMNS)).toBe("Nothing cut yet");
    expect(holdsWords(order("A", { held: "hold", facts: [{ label: "Hold", value: "Waits for the drawing" }] as OrderRow["facts"] }), COLUMNS)).toBe("Waits for the drawing");
  });
});

describe("the expected finish", () => {
  const x = { line: "TR" as const, columns: COLUMNS }, end = (day: string | null): OrderEnd => ({ day, component: "Tank", at: "Welding", unknown: [] });
  it("is the order's one day in every group, however far, or not known yet", () => {
    for (const o of [order("A"), order("A", { expected: "2030-06-03" }), order("A", { late: lateFor(2) })]) expect(callRow(o, { ...x, finish: end("2030-06-03") })).toMatchObject({ expected: "2030-06-03", expectedSays: formatDayShort("2030-06-03") });
    expect(callRow(order("A"), { ...x, finish: null })).toMatchObject({ expected: null, expectedSays: "Not known yet" });
  });
  it("says nothing while it is still being read", () => {
    expect(callRow(order("A"), x).expectedSays).toBe("");
  });
});

describe("the page's groups", () => {
  const of = (o: OrderRow, to: CallTo): CallRow & { to: CallTo } => ({ ...callRow(o, { line: "TR", columns: COLUMNS }), to });
  const calls = callsOf([
    of(order("W1", { late: lateFor(9), held: "Welding" }), "Welding"), of(order("C1", { late: lateFor(1), left: 5 }), "Cut"), of(order("C2", { late: lateFor(4), left: 7 }), "Cut"),
    of(order("S1", { late: lateFor(30) }), "start"), of(order("S2", { late: lateFor(30) }), "start"), of(order("S3", { late: lateFor(30) }), "start"),
    of(order("L1", { expected: "2030-02-02", left: 1, due: "2030-01-01" }), "Cut"), of(order("L2", { expected: "2030-02-02", left: 12 }), "Cut"), of(order("R1"), "Cut"),
  ]);
  it("the department with the most late orders first, orders not begun after every department", () => {
    expect(calls.late.map((g) => [g.to, g.rows.map((r) => r.mo), g.units])).toEqual([["Cut", ["C2", "C1"], 12], ["Welding", ["W1"], 20], ["start", ["S1", "S2", "S3"], 60]]);
  });
  it("what will be late by the units left, an order in one group only", () => {
    expect(calls.soon.map((r) => r.mo)).toEqual(["L2", "L1"]);
    expect(calls.rest.map((r) => r.mo)).toEqual(["R1"]);
  });
});

describe("the types and the boxes' line", () => {
  it("each line's types with their orders", () => {
    const rows = [{ line: "TR", type: "1000 kVA" }, { line: "TR", type: "500 kVA" }, { line: "TR", type: "500 kVA" }, { line: "MB", type: "DMB" }] as CallRow[];
    expect(callTypes(rows, ["TR", "MB"]).map((t) => [t.value, t.count])).toEqual([["TR|500 kVA", 2], ["TR|1000 kVA", 1], ["MB|DMB", 1]]);
  });
  it("one sentence: past their due day or not, and whether the plans finish", () => {
    const rows = [{ line: "LV", due: "2030-01-31", group: "rest" }, { line: "MB", due: "2030-01-31", group: "rest" }] as CallRow[];
    expect(boxesSays(rows, [{ line: "LV", finishes: false }, { line: "MB", finishes: false }])).toMatch(/^None is past its due day, all are due on .+\. Neither plan will finish at this pace\.$/);
    expect(boxesSays([{ ...rows[0], group: "late" }, rows[1]], [{ line: "LV", finishes: true }, { line: "MB", finishes: null }])).toBe("1 of 2 is past its due day.");
    expect(boxesSays([], [{ line: "LV", finishes: true }])).toBeNull();
  });
});
