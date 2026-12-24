import { describe, expect, it } from "vitest";
import { chipHolds, inOrder, orderHas, orderListOf, waitsFor, waitsWords, type OrderRow } from "./orderList";
import type { BoardCell, BoardRow, OrderBoard } from "./orderBoard";
import type { OrderParts, OrderPart } from "@/lib/tracking/engine";

// #1281: the orders, a row each, with what holds them and what the held component waits for.

const part = (no: number, perUnit: number, done: number, missing = false, key = true): OrderPart => ({ no, name: `P${no}`, key, perUnit, needed: 30 * perUnit, done, left: 30 * perUnit - done, next: 0, missing, loose: 0 });
const partsOf = (component: string, stage: string, done: number, parts: OrderPart[]): Pick<OrderParts, "components"> =>
  ({ components: [{ component, stages: [{ stage, plan: 30, done, left: 30 - done, nextUnit: done + 1, parts, madeDay: 0, madeNight: 0 }] }] });
const cell = (need: number, stages: [string, number][], holds: BoardCell["holds"] = null): BoardCell => ({ need, outside: 0, done: Math.min(...stages.map(([, n]) => n)), segments: stages.map(([stage, done]) => ({ stage, done })), holds });
const row = (mo: string, more: Partial<BoardRow> = {}): BoardRow => ({
  mo, bom: "B1", customer: "", soi: "", kva: "", months: ["Jan-2030"], planWeek: null, required: 30, made: 10, left: 20, progress: null, status: "Open", delivery: "", due: "2030-01-20", daysLate: null,
  reason: "", recovery: "", facts: [], late: false, urgent: false, priority: false, noMap: false, held: "Cut", heldPart: "Tank", cells: { TN: cell(30, [["Cut", 27], ["Welding", 27], ["ShotBlast", 10]], "Cut") }, ...more });
const board = (rows: BoardRow[]): OrderBoard => ({ line: "TR", day: "2030-01-22", columns: [], reads: "", rows });
const late = new Map([["MO-2", { moKey: "MO-2 | S", daysLate: 5, reason: null, words: "" }]]);

describe("what a held component waits for", () => {
  it("counts the units its other parts make up, and names the parts that are short", () => {
    const w = waitsFor({ held: "Cut", heldPart: "Tank" }, partsOf("Tank", "Cutting", 27, [part(1, 1, 30), part(2, 2, 60), part(3, 1, 27, true), part(4, 1, 27, true)]))!;
    expect(w).toEqual({ units: 3, parts: ["3", "4"] });
    expect(waitsWords(w)).toBe("3 wait for parts 3 and 4");
    expect(waitsWords({ units: 1, parts: ["3", "4", "5"] })).toBe("1 waits for parts 3 and 2 more");
    expect(waitsWords({ units: 0, parts: ["9"] })).toBe("Waits for part 9");
  });
  it("says nothing when no piece waits, when nothing is short, and for a component it has no parts of", () => {
    expect(waitsFor({ held: "Cut", heldPart: "Tank" }, partsOf("Tank", "Cutting", 0, [part(1, 1, 0, true)]))).toBeNull();
    expect(waitsFor({ held: "Cut", heldPart: "Tank" }, partsOf("Tank", "Cutting", 27, [part(1, 1, 30)]))).toBeNull();
    expect(waitsFor({ held: "Cut", heldPart: "Core frame" }, partsOf("Tank", "Cutting", 27, []))).toBeNull();
  });
  it("finds a box's part and the core frame by the engine's names", () => {
    const p = [part(1, 1, 5), part(2, 1, 0, true)];
    expect(waitsFor({ held: "Bending", heldPart: "Main doors" }, partsOf("M. D.", "Bending", 0, p))?.parts).toEqual(["2"]);
    expect(waitsFor({ held: "Cut", heldPart: "Core frame" }, partsOf("Core", "Cutting", 0, p))?.parts).toEqual(["2"]);
  });
});

describe("the orders, a row each", () => {
  const rows = orderListOf(board([row("MO-1"), row("MO-2", { due: "2030-01-17" }), row("MO-3", { left: 0, held: "ShotBlast", cells: { CF: cell(20, [["Cut", 20], ["Welding", 20], ["ShotBlast", 12]], "ShotBlast") } })]), late,
    { expected: new Map([["MO-1", "2030-02-02"], ["MO-2", "2030-02-02"]]), parts: new Map(), week: new Set(["MO-3"]) }).rows;
  const of = (mo: string) => rows.find((r) => r.mo === mo)!;
  it("the orders the week plan promises", () => expect(rows.filter(chipHolds.week).map((r) => r.mo)).toEqual(["MO-3"]));
  it("a late order is late, not going to be; one expected after its day will be", () => {
    expect([of("MO-1").expected, of("MO-2").expected, of("MO-2").late?.daysLate]).toEqual(["2030-02-02", null, 5]);
    expect(rows.filter(chipHolds.late).map((r) => r.mo)).toEqual(["MO-2"]);
    expect(rows.filter(chipHolds.soon).map((r) => r.mo)).toEqual(["MO-1"]);
    expect(rows.filter(chipHolds.unsaid).map((r) => r.mo)).toEqual(["MO-2"]);
  });
  it("names the larger pile further on, and what is still to do when every unit counts as made", () => {
    expect(of("MO-1").most).toEqual({ station: "ShotBlast", units: 17 });
    expect(of("MO-3")).toMatchObject({ most: null, after: { units: 8, at: "ShotBlast" } });
  });
  it("puts the latest first, keeps every order in every grouping, and finds by any word", () => {
    expect(inOrder(rows, null).map((x) => x.row.mo)[0]).toBe("MO-2");
    for (const by of ["held", "bom", "week", "due"] as const) expect(inOrder(rows, by).map((x) => x.row.mo).sort()).toEqual(["MO-1", "MO-2", "MO-3"]);
    expect(rows.filter((r: OrderRow) => orderHas(r, "b1 mo-3")).map((r) => r.mo)).toEqual(["MO-3"]);
  });
  it("puts those closest to finished first when asked, the finished last", () => {
    const list = [{ mo: "A", left: 6, progress: 0.4 }, { mo: "B", left: 0, progress: 1 }, { mo: "C", left: 2, progress: 0.8 }] as OrderRow[];
    expect(inOrder(list, "near").map((x) => x.row.mo)).toEqual(["C", "A", "B"]);
  });
});
