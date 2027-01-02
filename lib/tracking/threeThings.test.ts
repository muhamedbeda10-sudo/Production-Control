import { describe, expect, it } from "vitest";
import "@/tests/in2026";
import type { MapStop } from "./factoryMap";
import { threeThings, type ThingsFrom } from "./threeThings";

const row = (bom: string, daysLate: number, line = "TR") => ({ line, bom, mo: `MO-${bom}`, daysLate, left: 4 }) as ThingsFrom["late"][number]["rows"][number];
const ask = (over: Partial<ThingsFrom["asks"][number]> = {}): ThingsFrom["asks"][number] => ({ state: "missed", line: "TR", to: "Painting", bom: "B1", mo: "1", what: "6 tanks", due: "2026-12-08", qty: 6, came: 2, short: 4, ...over });
const stop = (name: string, station: MapStop["station"], days: number | null) => ({ name, station, days, what: "9 cases", sure: "papers on 9 of 10 days" }) as MapStop;
const none: ThingsFrom = { late: [], asks: [], map: [], papers: null };
const all: ThingsFrom = {
  late: [{ to: "Welding", rows: [row("B7", 12), row("B8", 1)] }, { to: "start", rows: [row("B9", 30)] }], asks: [ask({ state: "open" }), ask(), ask({ bom: "B2", due: "2026-12-06" })],
  map: [{ line: "TR", stops: [stop("Welding", "Welding", 3), stop("Delivery", "Delivered", null)] }, { line: "MB", stops: [stop("Bending", "Bending", 48.2)] }],
  papers: { day: "2026-12-08", missing: [{ dept: "Welding", line: "TR", shift: "Night" }, { dept: "Bending", line: "LV", shift: "Day" }, { dept: "Bending", line: "MB", shift: "Day" }], machines: [{ machine: "Press 1", shift: "Night" }] },
};

describe("the three things of the day (R033, made-up figures)", () => {
  it("in their order: who holds the most late orders, the request most past its day, the longest known queue", () => {
    expect(threeThings(all).map((t) => [t.kind, t.line, t.to, t.bom, t.figure, t.title, t.says, t.href])).toEqual([
      ["late", "TR", "Welding", "B7", 2, "Ask welding: 2 late orders", "The oldest is B7, 12 days late, 4 left", "/orders?line=TR&ask=Welding"],
      ["ask", "TR", "Painting", "B2", 4, "Painting did not bring 6 tanks", "B2, asked for by 6 Dec, 2 of 6 came, and 1 more request past its day", "/orders?view=asked"],
      ["queue", "MB", "Bending", "", 48.2, "Bending has 48 days of work waiting", "Meter boxes: 9 cases, papers on 9 of 10 days", "/orders?line=MB&view=station&at=Bending"],
    ]);
  });
  it("the papers come up when one of the three is not there, a department's paper of a shift once", () => {
    expect(threeThings({ ...all, asks: [ask({ state: "paper" })] })[2]).toMatchObject({ kind: "paper", figure: 3, title: "3 papers of 8 Dec not in", says: "Welding, night shift; Bending, day shift; Press 1, night shift" });
  });
  it("a sentence past its day has no units; late orders of two lines open on all of them; nothing gives nothing", () => {
    expect(threeThings({ ...none, asks: [ask({ state: "past", to: "", bom: "", mo: "", what: "Send the drawing", qty: null, came: null, short: null })] })[0]).toMatchObject({ title: "Not done yet: Send the drawing", says: "Asked for by 8 Dec", figure: null, unit: "" });
    expect(threeThings({ ...none, asks: [ask({ what: "Clean the booth", qty: null, came: null, short: null })] })[0].title).toBe("Painting, not done yet: Clean the booth");
    expect(threeThings({ ...none, late: [{ to: "start", rows: [row("B1", 2), row("F1", 1, "LV")] }] })[0]).toMatchObject({ line: null, to: "", href: "/orders?ask=start", title: "Start or move its date: 2 late orders" });
    expect(threeThings(none)).toEqual([]);
  });
});
