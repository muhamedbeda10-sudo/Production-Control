import { describe, expect, it } from "vitest";
import type { OrderRow } from "@/lib/domain/orderList";
import type { StationList, StationRow } from "@/lib/domain/stationList";
import type { Decision } from "./decideFirst";
import { handoverStory, orderStory, recordsStory, reportStory, stationStory, todayStory } from "./pageStories";

// made-up rows
const late = (daysLate: number, reason: string | null = null) => ({ moKey: "", daysLate, reason, words: "" });
const row = (more: Partial<Decision>): Decision => ({ kind: "late", tone: "danger", line: "LV", what: "2 orders are late", where: "LV panels", much: "1,240 units left", muchMore: "", since: "Oldest 4 days", sinceMore: "", holds: "Cutting holds 3 components of all of them", ...more });
const order = (mo: string, more: Partial<OrderRow>) => ({ mo, held: "Cut", heldPart: "Tank", late: null, expected: null, ...more }) as OrderRow;
const at = (mo: string, station: StationRow["station"], ready: number, days?: number, more: Partial<StationRow> = {}) => ({ key: `${mo}|${station}|${ready}`, mo, station, part: "Tank", ready, toMake: false, late: days ? late(days) : null, ...more }) as StationRow;

describe("the pages' stories", () => {
  it("tells today from its own rows, the first three to decide with their figure", () => {
    const s = todayStory([{ row: row({}), href: "/a" }, { row: row({ kind: "stood", line: null, much: "15.25 hours" }), href: "/b" }, { row: row({ kind: "soon" }), href: "/c" }, { row: row({ kind: "outside", line: null }), href: "/d" }], [{ line: "TR", late: 0, left: 5 }, { line: "LV", late: 2, left: 1240 }]);
    expect(s.now.title).toBe("2 orders are late");
    expect(s.meaning.title).toBe("First: 2 orders are late");
    expect(s.decide.ways.map((w) => [w.figure, w.says, w.href])).toEqual([["1,240", "Push the late orders: LV panels", "/a"], ["15.25", "Ask why the machines stood", "/b"], ["1,240", "Save the orders that will be late: LV panels", "/c"]]);
  });
  it("says when nothing asks for a decision", () => {
    for (const s of [todayStory([], []), handoverStory([], 0, String, "/log"), reportStory([], "4 Jan"), orderStory([order("9001", {})], String, String)]) {
      expect(s.decide.ways).toEqual([]);
      expect(s.decide.title).toBe("Nothing has to be decided here now");
    }
    expect(reportStory([], "4 Jan").now.title).toBe("The report of 4 Jan is ready to send");
  });
  it("counts a late order once over the stations, and names each order once", () => {
    const list: StationList = { line: "TR", stations: [{ station: "Cut", ready: 9, orders: 2, late: 1, toMake: 0 }, { station: "Welding", ready: 5, orders: 2, late: 2, toMake: 0 }], rows: [at("9001", "Cut", 9, 7), at("9001", "Welding", 2, 7), at("9001", "Welding", 1, 7), at("9002", "Welding", 2, 3), at("9003", "Welding", 6, 9, { toMake: true })] };
    const s = stationStory({ ...list, rows: list.rows.filter((r) => r.mo !== "9003") }, (x) => `/at/${x}`, (mo) => `/o/${mo}`);
    expect(s.meaning.title).toBe("Every late order has work at one station: welding");
    expect(s.decide.ways.map((w) => [w.figure, w.says, w.href])).toEqual([["2", "Open welding", "/at/Welding"], ["2", "Weld the tank of 9001", "/o/9001"], ["2", "Weld the tank of 9002", "/o/9002"]]);
    expect(stationStory(list, String, String).decide.ways.some((w) => w.says.includes("9003"))).toBe(false); // fins to make are not ready
  });
  it("leads By order to the latest order, those with no reason and those that will be late", () => {
    const s = orderStory([order("9001", { late: late(4, "Plan change") }), order("9002", { late: late(12) }), order("9003", { expected: "2026-01-09" }), order("9004", { held: "closed", late: late(40) })], (c) => `/only/${c}`, (mo) => `/o/${mo}`);
    expect(s.now.title).toBe("2 of 3 open orders are late");
    expect(s.meaning).toMatchObject({ title: "2 of the late orders are held at one place: cutting", text: "The reason written most: plan change, on 1 order. 1 with no reason yet" });
    expect(s.decide.ways.map((w) => [w.figure, w.href])).toEqual([["12", "/o/9002"], ["1", "/only/unsaid"], ["1", "/only/soon"]]);
  });
  it("tells the records, the handover and the report", () => {
    const r = recordsStory({ total: 40, look: 3, kinds: [{ kind: "Hard to read", count: 3 }], machines: [{ name: "Laser, Day", count: 2, href: "/m" }], missing: [{ name: "Bending day" }], papersHref: "/p" });
    expect([r.now.title, r.meaning.title, r.decide.ways.map((w) => w.href)]).toEqual(["3 of 40 rows ask for a look", "All of them for one reason: hard to read", ["/m", "/p"]]);
    const h = handoverStory([{ mo: "9001", bom: "", parts: [], pieces: 4, daysLate: 2 }, { mo: "9002", bom: "", parts: [], pieces: 9, daysLate: null }], 5, String, "/log");
    expect([h.now.title, h.now.bars?.map((b) => b.label), h.meaning.title, h.decide.ways.at(-1)?.figure]).toEqual(["13 pieces of 2 orders are painted and still here", ["9002", "9001"], "1 of these orders is late, the oldest by 2 days", "5"]);
    const p = reportStory([{ level: "review", source: "Papers", count: 1, what: "1 paper missing", href: "/r" }, { level: "blocked", source: "Day", count: 1, what: "No papers", href: "/x" }], "4 Jan");
    expect([p.now.title, p.meaning.title, p.decide.ways[0].href]).toEqual(["1 check blocks the report of 4 Jan", "Day", "/x"]);
  });
});
