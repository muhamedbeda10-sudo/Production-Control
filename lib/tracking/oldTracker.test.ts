import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ENG, type TrackInputs } from "./engine";
import { ATT_ROSTER, attendanceDays, attendanceHistory, engineAttendance, lastMtrDay, lvTrackerRows, monthName, sheetOrderRows, trTracker, trTrackerRows } from "./oldTracker";
import { isoOf } from "./views";
import { planExtent, planTable } from "./plans";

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

  it("each run's rows come from its own plan extent, not the engine's shared PLAN (audit LOG-11)", () => {
    const own = ENG.computeAll({ ...inp, rd, shift: "Shift: Day + Night" });
    for (const line of ["TX", "MB", "LV"] as const) {
      const P = ENG.PLAN[line] as { lastData: number; totRow: number };
      expect(planExtent(inp, own, line)).toEqual({ lastData: P.lastData, totRow: P.totRow });
    }
    const tr = trTrackerRows(inp, own).length, lv = lvTrackerRows(inp, own).length;
    // another run in between, on a plan with fewer orders (a plan review, other inputs): the first run's rows stay
    ENG.computeAll({ ...inp, plans: { ...inp.plans, TX: inp.plans.TX.slice(0, -5) }, rd, shift: "Shift: Day + Night" });
    expect(trTrackerRows(inp, own).length).toBe(tr);
    expect(lvTrackerRows(inp, own).length).toBe(lv);
  });

  it("the last day the MTR has a delivery on (the note beside Delivered / Finished, audit LOG-6)", () => {
    expect(isoOf(lastMtrDay(inp)!)).toBe("2026-12-09");
    expect(lastMtrDay({ ...inp, mtr: [] })).toBeNull();
  });

  it("names the plan's month as the old tracker does", () => {
    expect(monthName("Nov-2026")).toBe("November 2026");
    expect(monthName("")).toBeNull();
  });
});

describe("old Plan Tracker: shot blast from the papers", () => {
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

  it("never more shot blasted than welded; what fits no order is counted apart, not dropped (audit LOG-7)", () => {
    const { rows, shot } = trTracker(inp, out);
    // 49028-004 Cable Box: welded 4, shot blast 6 before the cap
    const cb = rows.find((r) => r.mo === "PF01/MO/49028-004")!.items.CB;
    expect(cb.weld).toBe(4);
    expect(cb.shp).toBe(4);
    for (const r of rows) for (const it of ["TC", "TN", "CB", "MB", "AR"] as const) expect(r.items[it].shp).toBeLessThanOrEqual(r.items[it].weld);
    // every valid shot-blast piece is either on an order (row by row) or unplaced
    const ij = out.logIJ as string[][];
    const valid = inp.log.filter((r, i) => /^shot blast/i.test(String(r[2])) && ["Core", "Top Cover", "Tank", "Cable Box", "Mono Box", "Arrester Bracket"].includes(String(r[5]))
      && !String(r[8] ?? "").trim() && typeof r[6] === "number" && r[6] > 0 && typeof r[0] === "number" && r[0] <= rd && String(ij[i][0]).startsWith("✓") && ij[i][1] === "TX");
    const total = valid.reduce((t, r) => t + (r[6] as number), 0);
    const onOrders = shot.placed.reduce((t, p) => t + p.qty, 0), apart = Object.values(shot.unplaced).reduce((t, q) => t + (q ?? 0), 0);
    expect(onOrders + apart).toBe(total);
    expect(apart).toBeGreaterThan(0);
    // the rows' figures are the placements, summed
    for (const it of ["TC", "TN", "CB"] as const) expect(rows.reduce((t, r) => t + r.items[it].shp, 0)).toBe(shot.placed.filter((p) => p.item === it).reduce((t, p) => t + p.qty, 0));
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

  it("the history: the engine's own rows by day, day and night apart, for the departments asked; man-hours as the table counts them", () => {
    const welding = new Set(["Welding"] as const);
    const h = attendanceHistory(inp, welding, { short: 8, overtime: 3 });
    const day = isoOf(ENG.logDays(inp)[1]);
    const rows = (inp.att ?? []).filter((r) => isoOf(r[0] as number) === day && String(r[2]).trim().toLowerCase() === "welding tx");
    const present = (shift: string) => rows.filter((r) => r[1] === shift).reduce((t, r) => t + (r[3] as number), 0);
    expect(h.get(day)).toMatchObject({ day: present("Day"), night: present("Night"), depts: new Set(["Welding"]) });
    const ot = rows.reduce((t, r) => t + (r[7] as number), 0);
    expect(h.get(day)!.hours).toBe(Math.round(((present("Day") + present("Night")) * 8 + ot * 3) * 10) / 10);
    // every day with a roster department's row is a history day, and no other
    const all = attendanceHistory(inp, new Set(Object.values(ATT_ROSTER)), { short: 8, overtime: 3 });
    expect([...all.keys()].sort()).toEqual([...attendanceDays(inp).keys()].sort());
    expect(attendanceHistory(inp, new Set(), { short: 8, overtime: 3 }).size).toBe(0);
  });
});

describe("old Orders Registry: the sheet's orders", () => {
  it("one registry row per Plan Tracker order of the line, its qty and plan month", () => {
    const tracker = { tr: trTrackerRows(inp, out), lv: lvTrackerRows(inp, out) };
    const tr = sheetOrderRows(tracker, "TR"), lv = sheetOrderRows(tracker, "LV");
    expect(tr.map((r) => r.mo)).toEqual(tracker.tr.map((r) => r.mo));
    expect(lv.map((r) => r.mo)).toEqual(tracker.lv.map((r) => r.mo));
    const t = tr.find((r) => r.mo === "PF01/MO/49333")!, tt = tracker.tr.find((r) => r.mo === "PF01/MO/49333")!;
    expect([t.planQty, t.bom, t.source]).toEqual([tt.required, tt.bom, tt.months[0]]);
    const m = lv.find((r) => r.mo === "SF01/MO/16637")!;
    expect(m.planQty).toBeGreaterThan(0);
    expect(m.fgCode).toBe(tracker.lv.find((r) => r.mo === "SF01/MO/16637")!.fgCode);
    expect(new Set([...tr, ...lv].map((r) => r.source)).has(null)).toBe(false);
  });
});

describe("audit 09-12: Fins and the group Achv.", () => {
  it("Fins = fins welded on the plan (36609 = 60), not the OSP spec cell", () => {
    const r = trTrackerRows(inp, out).find((x) => x.mo.includes("36609"));
    expect(r?.fins).toBe("60");
  });
});
