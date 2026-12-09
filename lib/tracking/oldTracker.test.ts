import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ENG, type TrackInputs } from "./engine";
import { attendanceDays, engineAttendance, engineReportOrders, logEntries, lvTrackerRows, monthName, trTrackerRows } from "./oldTracker";
import { planTable } from "./plans";

// The old Plan Tracker filled by the engine (Beda 09-12 15:29): every order of the plans, with the plan's own numbers.
const inp = JSON.parse(gunzipSync(readFileSync(new URL("../../tests/fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url))).toString("utf8")) as TrackInputs;
const rd = ENG.logDays(inp)[0];
const out = ENG.computeAll({ ...inp, rd, shift: "Shift: Day + Night" });

describe("old Plan Tracker rows from the engine", () => {
  it("transformers: one row per TX plan order, its components' stages and Done as the plan counts them", () => {
    const rows = trTrackerRows(inp, out), plan = planTable(inp, out, "TX");
    expect(rows).toHaveLength(plan.rows.length);
    const r = rows.find((x) => x.mo === "PF01/MO/49333")!;
    expect(r).toMatchObject({ bom: "12015E13M15", soi: "S01328-25", required: 6, complete: 6, remaining: 0, status: "closed", months: ["November 2026"], urgent: true });
    expect(r.items.CF).toMatchObject({ osp: 6, cut: 0, eligible: true }); // the core is bought in (OSP)
    expect(r.items.TC).toMatchObject({ cut: 6, weld: 6, paint: 6, delivered: 6, eligible: true });
    expect(r.items.MB.eligible).toBe(false); // '-' on the plan: not on this order
    // Done on the tracker = Done on the plan, for every order
    const doneOf = new Map(plan.rows.map((x) => [String(x[plan.mo]).match(/"([^"]+)"\)$/)?.[1] ?? String(x[plan.mo]), x[x.length - 3]]));
    for (const x of rows) expect(x.complete).toBe(doneOf.get(x.mo));
  });

  it("meter boxes and panels: parts as the old tracker's, the box where its slowest part stands", () => {
    const rows = lvTrackerRows(inp, out);
    const mb = rows.find((x) => x.mo === "SF01/MO/16637")!;
    expect(mb).toMatchObject({ family: "MB", mbKind: "D", complete: 647, remaining: 1353 });
    const hng = mb.parts!.find((p) => p.part === "HNG")!;
    expect(hng.state.required).toBe(6000); // three hinge covers a box
    const box = mb.parts!.find((p) => p.part === "BOX")!;
    expect(box.state).toMatchObject({ punched: 2000, punch: 2000, paint: 1394 });
    expect(rows.filter((x) => x.family === "").length).toBeGreaterThan(0);
  });

  it("names the plan's month as the old tracker does", () => {
    expect(monthName("Nov-2026")).toBe("November 2026");
    expect(monthName("")).toBeNull();
  });
});

describe("old screens: shot blast, Daily log entries and report from the engine", () => {
  it("SHB is the Log's shot blasting (never a copy of Paint); the core keeps its plan Paint", () => {
    const rows = trTrackerRows(inp, out);
    const sum = (it: "TN" | "TC" | "CB") => rows.reduce((t, r) => t + r.items[it].shp, 0);
    const shot = (part: string) => inp.log.filter((r) => /^shot blast/i.test(String(r[2])) && r[5] === part && !String(r[8] ?? "").trim() && typeof r[0] === "number" && r[0] <= rd)
      .reduce((t, r) => t + (r[6] as number), 0);
    // put on orders, never more than was shot blasted
    expect(sum("TN")).toBeGreaterThan(0);
    expect(sum("TN")).toBeLessThanOrEqual(shot("Tank"));
    expect(sum("TC")).toBeLessThanOrEqual(shot("Top Cover"));
    expect(rows.some((r) => r.items.TN.paint > 0 && r.items.TN.shp !== r.items.TN.paint)).toBe(true);
    for (const r of rows) {
      expect(r.items.CF.shp).toBeGreaterThanOrEqual(r.items.CF.paint);
      for (const it of ["TC", "TN", "CB"] as const) expect(r.items[it].shp).toBeLessThanOrEqual(r.required);
    }
  });

  it("Entries: every Log row once, on its line, newest first", () => {
    const e = logEntries(inp, out, 100_000);
    const counted = inp.log.filter((r) => typeof r[0] === "number" && typeof r[6] === "number").length;
    expect(e.TR.length + e.LV.length).toBe(counted);
    expect(e.TR.some((r) => r.dept === "ShotBlast")).toBe(true);
    expect(e.LV.some((r) => r.dept === "Punching")).toBe(true);
    expect(e.TR[0].date >= e.TR[e.TR.length - 1].date).toBe(true);
    expect(logEntries(inp, out, 10).TR).toHaveLength(10);
  });

  it("Report: made today = Done(day) - Done(day before), split day / night; delays as the engine's", () => {
    const run = (day: number, log = inp.log) => ENG.computeAll({ ...inp, log, rd: day, shift: "Shift: Day + Night" });
    const dayEnd = run(rd, inp.log.filter((r) => !(r[0] === rd && r[1] === "Night")));
    const orders = engineReportOrders({ ...inp, rd }, { day: out, before: run(rd - 1), dayEnd }, rd);
    const tx = orders.filter((o) => o.line === "TR");
    const madeToday = orders.reduce((t, o) => t + o.madeToday, 0);
    expect(madeToday).toBeGreaterThan(0);
    for (const o of orders) expect(o.madeDay + o.madeNight).toBe(o.madeToday);
    // the engine's TX Done moved 767 -> 796 from the day before (probe, 09-12)
    expect(tx.reduce((t, o) => t + o.madeToday, 0)).toBe(29);
    const delayed = orders.filter((o) => o.delayed).length;
    expect(delayed).toBe((out.dl.rows as unknown[][]).filter((r) => r[0] === "D").length);
  });
});

describe("old Shifts screen: attendance from the engine", () => {
  it("both lines' departments as the engine's Daily Report counts them, own rows marked", () => {
    const day = ENG.logDays(inp)[1], o = ENG.computeAll({ ...inp, rd: day, shift: "Shift: Day + Night" });
    const g = engineAttendance({ ...inp, rd: day }, o, day);
    expect(g.map((x) => x.line)).toEqual(["TR", "LV"]);
    expect(g[0].rows.find((r) => r.dept === "Welding TX")).toMatchObject({ total: 35, present: 33, absent: 0, overtime: 25, recorded: true });
    expect(g[0].rows.reduce((t, r) => t + r.present, 0)).toBe(90);
    expect(g[1].rows.reduce((t, r) => t + r.present, 0)).toBe(102);
    expect(attendanceDays(inp).size).toBeGreaterThan(0);
  });
});
