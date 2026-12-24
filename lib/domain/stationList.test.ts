import { describe, expect, it } from "vitest";
import type { BoardCell, BoardRow } from "./orderBoard";
import { atStations, lateOf, openingStation, searchRows, stationListOf } from "./stationList";

// made-up orders: the repository is public
const cell = (need: number, done: Record<string, number>): BoardCell => ({ need, outside: 0, done: 0, holds: null, segments: Object.entries(done).map(([stage, d]) => ({ stage, done: d })) });
const row = (mo: string, over: Partial<BoardRow>): BoardRow => ({
  mo, bom: "B-1", customer: "", soi: "", kva: "", months: [], planWeek: null, required: 10, made: 0, left: 10, progress: null, status: "", delivery: "", due: "2026-01-10",
  daysLate: null, reason: "", recovery: "", facts: [], late: false, urgent: false, priority: false, noMap: false, held: "Cut", heldPart: "", cells: {}, ...over,
});
const columns = [{ key: "TN", label: "Tank" }, { key: "CF", label: "Core frame" }];

describe("ready at each station", () => {
  it("the station before has finished it, this one has not", () => {
    expect(atStations(cell(10, { Cut: 8, Welding: 5, ShotBlast: 5, Painting: 1 }))).toEqual([
      { station: "Cut", ready: 2, coming: null, ahead: 0 },
      { station: "Welding", ready: 3, coming: 2, ahead: 0 },
      { station: "ShotBlast", ready: 0, coming: 5, ahead: 0 },
      { station: "Painting", ready: 4, coming: 5, ahead: 0 },
    ]);
  });

  it("a later station ahead is never under zero, and is marked", () => {
    expect(atStations(cell(10, { Cut: 10, Welding: 0, ShotBlast: 6 })).at(-1)).toEqual({ station: "ShotBlast", ready: 0, coming: 10, ahead: 6 });
  });

  it("a component skips the stations it has none of, and pressing stands on its own", () => {
    expect(atStations(cell(4, { Cut: 4, ShotBlast: 1, Delivered: 0 })).map((s) => [s.station, s.ready])).toEqual([["ShotBlast", 3], ["Delivered", 1]]);
    expect(atStations(cell(9, { Punching: 6, Pressing: 2, Bending: 2 })).map((s) => [s.station, s.ready])).toEqual([["Cut", 3], ["Pressing", 4], ["Bending", 0]]);
  });

  it("pieces a box: the need is the component's own", () => {
    expect(atStations(cell(30, { Punching: 12, Bending: 0 }))[1]).toMatchObject({ ready: 12, coming: 18 });
  });

  it("the latest order first, then the nearest due day; the counts are the rows'", () => {
    const tank = { TN: cell(10, { Cut: 6, Welding: 2 }) };
    const list = stationListOf({ line: "TR", columns, rows: [
      row("A", { cells: tank, due: "2026-01-05" }), row("B", { cells: tank, due: "2026-01-20" }), row("C", { cells: tank, due: "2026-01-02" }),
      row("X", { cells: tank, held: "closed" }), row("Y", { cells: tank, required: 0 }),
    ] }, new Map([["B", { moKey: "B | S", daysLate: 3, reason: null, words: "" }]]));
    expect(list.rows.filter((r) => r.station === "Welding").map((r) => r.mo)).toEqual(["B", "C", "A"]);
    expect(list.stations).toEqual([{ station: "Cut", ready: 12, orders: 3, late: 1, toMake: 0 }, { station: "Welding", ready: 12, orders: 3, late: 1, toMake: 0 }]);
  });

  it("fins stand under welding as still to make, outside its sum", () => {
    const list = stationListOf({ line: "TR", columns, rows: [row("A", { cells: { TN: cell(10, { Cut: 6, Welding: 6 }) } })] }, new Map(), new Map([["A|", 7]]));
    expect(list.stations.find((s) => s.station === "Welding")).toEqual({ station: "Welding", ready: 0, orders: 0, late: 0, toMake: 7 });
    const late = stationListOf({ line: "TR", columns, rows: [row("A", { cells: { TN: cell(10, { Cut: 6, Welding: 6 }) } })] }, new Map([["A", { moKey: "A | S", daysLate: 7, reason: null, words: "" }]]), new Map([["A|", 7]]));
    expect(late.stations.find((s) => s.station === "Welding")).toMatchObject({ ready: 0, late: 1 }); // the count is the table's own
    expect(list.rows.find((r) => r.toMake)).toMatchObject({ part: "Fins", ready: 7, station: "Welding" });
  });

  it("an order in two months' plans keeps a row and its own fins for each", () => {
    const at = { cells: { TN: cell(10, { Cut: 6, Welding: 6 }) } };
    const list = stationListOf({ line: "TR", columns, rows: [row("A", { ...at, months: ["May 2026"] }), row("A", { ...at, months: ["June 2026"] })] }, new Map(), new Map([["A|May 2026", 5], ["A|June 2026", 8]]));
    expect(list.rows.filter((r) => r.toMake).map((r) => r.ready).sort()).toEqual([5, 8]);
    expect(new Set(list.rows.map((r) => r.key)).size).toBe(list.rows.length);
  });

  it("opens where the most late orders wait, else at the first with something ready", () => {
    const at = (station: "Cut" | "Welding" | "ShotBlast", ready: number, late: number) => ({ station, ready, orders: 1, late, toMake: 0 });
    expect(openingStation({ stations: [at("Cut", 9, 1), at("Welding", 2, 3), at("ShotBlast", 5, 3)] })).toBe("Welding");
    expect(openingStation({ stations: [at("Cut", 0, 0), at("Welding", 2, 0)] })).toBe("Welding");
    expect(openingStation({ stations: [] })).toBeNull();
  });

  it("the search takes every word typed; the picked late orders are named once, the others counted", () => {
    const tank = { TN: cell(10, { Cut: 6, Welding: 2 }) };
    const { rows } = stationListOf({ line: "TR", columns, rows: [row("A-1", { cells: tank }), row("K-7", { cells: tank })] }, new Map([["K-7", { moKey: "K-7 | S", daysLate: 3, reason: null, words: "" }]]));
    expect(new Set(searchRows(rows, " k-7  tank ").map((r) => r.mo))).toEqual(new Set(["K-7"]));
    expect(searchRows(rows, "k-7 nothing")).toEqual([]);
    expect(lateOf(rows)).toEqual({ late: ["K-7 | S"], others: 1 });
  });
});
