import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ATT_COLS, ENG, type Cell, type GapsRaw, type TrackInputs } from "./engine";
import { cellText } from "./cells";
import { TYPED_NOTE } from "./intake";
import { ATT_ROSTER, attShiftText, attendanceDays, attendanceHistory, engineAttendance, lastMtrDay, lvTrackerRows, toDateDay, monthName, sheetOrderRows, shotClosedByPainting, trTrackerRows, txShotPlacement, TX_ITEM } from "./oldTracker";
import { isoOf } from "@/lib/domain/dates";
import { MBP } from "./engine/layout";
import { MB_PIECES, mbPiecesOfPlanPart } from "@/lib/domain/rules/meterBoxPieces";

// The old Plan Tracker filled by the engine (Beda 09-12 15:29): every order of the plans, with the plan's own numbers.
const inp = JSON.parse(gunzipSync(readFileSync(new URL("../../tests/fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url))).toString("utf8")) as TrackInputs;
const rd = ENG.logDays(inp)[0];
const out = ENG.computeAll({ ...inp, rd, shift: "Shift: Day + Night" });

describe("old Plan Tracker rows from the engine", () => {
  it("transformers: one row per TX plan order, its components' stages and Done as the plan counts them", () => {
    const rows = trTrackerRows(out), plan = out.result.plans.TX;
    expect(rows).toHaveLength(plan.length);
    const r = rows.find((x) => x.mo === "PF01/MO/49333")!;
    expect(r).toMatchObject({ bom: "12015E13M15", soi: "S01328-25", required: 6, complete: 6, remaining: 0, status: "closed", months: ["November 2026"], urgent: true });
    expect(r.items.CF).toMatchObject({ osp: 6, cut: 0, eligible: true }); // the core is bought in (OSP)
    expect(r.items.TC).toMatchObject({ cut: 6, weld: 6, paint: 6, delivered: 6, eligible: true });
    expect(r.items.MB.eligible).toBe(false); // '-' on the plan: not on this order
    // Done on the tracker = Done on the plan, for every order ...
    // ... and = the TX Plan tab's own Done column (fillPlanRows, what the Excel file writes), by the plan's row
    const tab = out.plans.TX.sum ?? [], P = out.PLAN.TX;
    const doneOf = new Map(inp.plans.TX.slice(3, P.lastData).map((row, i) => [String(row[P.mo]), tab[i]?.[1]]));
    for (const x of rows) expect(x.complete).toBe(doneOf.get(x.mo));
  });

  it("meter boxes and panels: parts as the old tracker's, the box where its slowest part stands", () => {
    const rows = lvTrackerRows(out);
    const mb = rows.find((x) => x.mo === "SF01/MO/16637")!;
    expect(mb).toMatchObject({ family: "MB", mbKind: "D", complete: 647, remaining: 1353 });
    const hng = mb.parts!.find((p) => p.part === "HNG")!;
    expect(hng.state.required).toBe(6000); // three hinge covers a box
    const box = mb.parts!.find((p) => p.part === "BOX")!;
    expect(box.state).toMatchObject({ punched: 2000, punch: 2000, paint: 1394 });
    expect(rows.filter((x) => x.family === "").length).toBeGreaterThan(0);
  });

  it("a meter box whose product names neither DMB nor SMB keeps three hinge covers a box (#273)", () => {
    const rename = (l: (typeof out.result.plans.MB)[number]) => (l.mo === "SF01/MO/16637" ? { ...l, product: "Meter box GI" } : l);
    const renamed = { ...out, result: { ...out.result, plans: { ...out.result.plans, MB: out.result.plans.MB.map(rename) } } };
    const was = lvTrackerRows(out).find((x) => x.mo === "SF01/MO/16637")!;
    const mb = lvTrackerRows(renamed).find((x) => x.mo === "SF01/MO/16637")!;
    expect(mb.mbKind).toBeNull();
    expect(mb.parts!.find((p) => p.part === "HNG")!.state.required).toBe(6000);
    expect(mb.state).toEqual(was.state); // the box's stages as before: no part counted short
    expect(mb.complete).toBe(647);
    // no part the tracker knows: no parts pill (an empty list would open on nothing)
    const odd = (l: (typeof out.result.plans.MB)[number]) => (l.mo === "SF01/MO/16637" ? { ...l, product: "CT MB", parts: l.parts.map((p) => ({ ...p, part: "COVER" })) } : l);
    const none = { ...out, result: { ...out.result, plans: { ...out.result.plans, MB: out.result.plans.MB.map(odd) } } };
    expect(lvTrackerRows(none).find((x) => x.mo === "SF01/MO/16637")!.parts).toBeNull();
  });

  it("each run's rows come from its own plan extent, not the engine's shared PLAN (audit LOG-11)", () => {
    const own = ENG.computeAll({ ...inp, rd, shift: "Shift: Day + Night" });
    const tr = trTrackerRows(own).length, lv = lvTrackerRows(own).length;
    // another run in between, on a plan with fewer orders (a plan review, other inputs): the first run's rows stay
    ENG.computeAll({ ...inp, plans: { ...inp.plans, TX: inp.plans.TX.slice(0, -5) }, rd, shift: "Shift: Day + Night" });
    expect(trTrackerRows(own).length).toBe(tr);
    expect(lvTrackerRows(own).length).toBe(lv);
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

describe("old Plan Tracker: shot blast from the papers, closed by painting", () => {
  it("SHB is the Log's shot blasting, never below the part's plan Paint (painting closes shot blasting, #797)", () => {
    const rows = trTrackerRows(out), shot = txShotPlacement({ ...inp, rd }, out);
    const papers = (mo: string, it: string) => shot.placed.filter((p) => p.mo === mo && p.item === it).reduce((t, p) => t + p.qty, 0);
    let lifted = 0, byPapers = 0;
    for (const r of rows) for (const it of ["CF", "TC", "TN", "CB", "MB", "AR"] as const) {
      const c = r.items[it];
      if (!c.eligible || c.osp) continue;
      // the papers' own figure, lifted to the plan Paint where painting is ahead of it, never above the order
      expect(c.shp).toBe(Math.max(papers(r.mo, it), c.paint));
      expect(c.shp).toBeLessThanOrEqual(r.required);
      if (c.paint > papers(r.mo, it)) lifted++;
      if (papers(r.mo, it) > c.paint) byPapers++;
    }
    expect(lifted).toBeGreaterThan(0);
    expect(byPapers).toBeGreaterThan(0);
  });

  it("shot blasting: Trace's placement per paper is the engine's to the piece; what fits no order is counted apart (audit LOG-7)", () => {
    const rows = trTrackerRows(out), shot = txShotPlacement({ ...inp, rd }, out);
    // every valid shot-blast piece is either on an order (paper by paper) or unplaced
    const ij = out.logIJ as string[][];
    const valid = inp.log.filter((r, i) => /^shot blast/i.test(String(r[2])) && ["Core", "Top Cover", "Tank", "Cable Box", "Mono Box", "Arrester Bracket"].includes(String(r[5]))
      && !String(r[8] ?? "").trim() && typeof r[6] === "number" && r[6] > 0 && typeof r[0] === "number" && r[0] <= rd && String(ij[i][0]).startsWith("✓") && ij[i][1] === "TX");
    const total = valid.reduce((t, r) => t + (r[6] as number), 0);
    const onOrders = shot.placed.reduce((t, p) => t + p.qty, 0), apart = Object.values(shot.unplaced).reduce((t, q) => t + (q ?? 0), 0);
    expect(onOrders + apart).toBe(total);
    // per order and item, the placements never pass the engine's own shot blasting (the Plan Tracker's SHB), which is
    // more only where painting closed it (#797): the carried line Trace adds is that difference
    for (const line of out.result.plans.TX) for (const [part, q] of Object.entries(line.shotBlast))
      expect(shot.placed.filter((p) => p.mo === String(line.mo) && p.item === (TX_ITEM as Record<string, string>)[part.toLowerCase()]).reduce((t, p) => t + p.qty, 0)).toBeLessThanOrEqual(q);
    const lines = shot.placed.map((p) => ({ day: 0, shift: "", stage: "Shot Blasting", part: String(inp.log[p.i][5]), mo: p.mo, qty: p.qty, partsNo: "", pieces: null, machine: "", kind: "paper" as const, source: "", i: p.i }));
    const carried = shotClosedByPainting(rows, lines);
    for (const it of ["CF", "TC", "TN", "CB"] as const)
      expect(rows.reduce((t, r) => t + r.items[it].shp, 0)).toBe(shot.placed.filter((p) => p.item === it).reduce((t, p) => t + p.qty, 0) + carried.filter((l) => (TX_ITEM as Record<string, string>)[l.part.toLowerCase()] === it).reduce((t, l) => t + l.qty, 0));
  });

});

/** An attendance row with the named cells filled (the rest blank). */
const rowOf = <C extends Record<string, number>>(cols: C, f: Partial<Record<keyof C, Cell>>): Cell[] => {
  const r: Cell[] = Array(Math.max(...Object.values(cols)) + 1).fill("");
  for (const [k, v] of Object.entries(f)) r[cols[k as keyof C]] = v as Cell;
  return r;
};

describe("old Shifts screen: attendance from the engine", () => {
  it("both lines' departments as the engine's Daily Report counts them, own rows marked", () => {
    const day = ENG.logDays(inp)[1], o = ENG.computeAll({ ...inp, rd: day, shift: "Shift: Day + Night" });
    const g = engineAttendance({ ...inp, rd: day }, o, day);
    expect(g.map((x) => x.line)).toEqual(["TR", "LV"]);
    expect(g[0].rows.find((r) => r.dept === "Welding TX")).toMatchObject({ total: 35, present: 33, absent: 0, overtime: 25, shifts: [{ shift: "Day", state: "papers" }, { shift: "Night", state: "papers" }] });
    expect(g[0].rows.reduce((t, r) => t + r.present, 0)).toBe(90);
    expect(g[1].rows.reduce((t, r) => t + r.present, 0)).toBe(102);
    expect(attendanceDays(inp).size).toBeGreaterThan(0);
  });

  it("ADR 0042 (#402): a shift with production and no attendance paper is said, counted 0; a carried row says its day; a typed one says so", () => {
    const day = ENG.logDays(inp)[1], o = ENG.computeAll({ ...inp, rd: day, shift: "Shift: Day + Night" });
    const welding = (r: Cell[]) => r[ATT_COLS.date] === day && cellText(r[ATT_COLS.dept]).trim() === "Welding TX";
    // the Welding TX night paper gone: its production stays, its attendance is none
    const att = (inp.att ?? []).filter((r) => !(welding(r) && r[ATT_COLS.shift] === "Night"));
    const gone = ENG.computeAll({ ...inp, att, rd: day, shift: "Shift: Day + Night" });
    // the Paper gaps' named list is the gaps' own list (the number lock pins that one, not the named copy)
    for (const out of [o, gone]) expect(out.result.papers.noAttendance).toEqual((out.gaps.raw as GapsRaw).prodNoAtt);
    expect(gone.result.papers.noAttendance).toContainEqual({ dept: "Welding TX", shift: "Night", from: "" });
    const row = (g: ReturnType<typeof engineAttendance>) => g[0].rows.find((r) => r.dept === "Welding TX")!;
    expect(row(engineAttendance({ ...inp, att, rd: day }, gone, day)).shifts).toEqual([{ shift: "Day", state: "papers" }, { shift: "Night", state: "noPaper" }]);
    const carried = [...att, rowOf(ATT_COLS, { date: day, shift: "Night", dept: "Welding TX", present: 30, note: "carried from 01-12-2026" })];
    const typed = (inp.att ?? []).map((r) => (welding(r) && r[ATT_COLS.shift] === "Night" ? Object.assign([...r], { [ATT_COLS.note]: TYPED_NOTE }) : r));
    expect(row(engineAttendance({ ...inp, att: carried, rd: day }, ENG.computeAll({ ...inp, att: carried, rd: day, shift: "Shift: Day + Night" }), day)).shifts[1]).toEqual({ shift: "Night", state: "carried", from: "01-12-2026" });
    expect(row(engineAttendance({ ...inp, att: typed, rd: day }, o, day)).shifts[1]).toEqual({ shift: "Night", state: "typed" });
    expect(attShiftText({ shift: "Night", state: "noPaper" })).toBe("Night: production recorded, no attendance paper (counted 0)");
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
    const tracker = { tr: trTrackerRows(out), lv: lvTrackerRows(out) };
    const tr = sheetOrderRows(tracker, "TR"), lv = sheetOrderRows(tracker, "LV"), mb = sheetOrderRows(tracker, "MB");
    expect(tr.map((r) => r.mo)).toEqual(tracker.tr.map((r) => r.mo));
    // the box plans: each line its own plan's orders (ADR 0026), together every box order once
    expect(lv.map((r) => r.mo)).toEqual(tracker.lv.filter((r) => r.family !== "MB").map((r) => r.mo));
    expect(mb.map((r) => r.mo)).toEqual(tracker.lv.filter((r) => r.family === "MB").map((r) => r.mo));
    expect(mb.length).toBeGreaterThan(0);
    const t = tr.find((r) => r.mo === "PF01/MO/49333")!, tt = tracker.tr.find((r) => r.mo === "PF01/MO/49333")!;
    expect([t.planQty, t.bom, t.source]).toEqual([tt.required, tt.bom, tt.months[0]]);
    const m = [...lv, ...mb].find((r) => r.mo === "SF01/MO/16637")!;
    expect(m.planQty).toBeGreaterThan(0);
    expect(m.fgCode).toBe(tracker.lv.find((r) => r.mo === "SF01/MO/16637")!.fgCode);
    expect(new Set([...tr, ...lv, ...mb].map((r) => r.source)).has(null)).toBe(false);
  });
});

describe("audit 09-12: Fins and the group Achv.", () => {
  it("Fins = fins welded on the plan (36609 = 60), not the OSP spec cell", () => {
    const r = trTrackerRows(out).find((x) => x.mo.includes("36609"));
    expect(r?.fins).toBe("60");
  });
});

describe("the to-date run counts the MTR's deliveries after the newest paper day (SCR-2)", () => {
  it("runs to the later of the newest paper day and the MTR's last day, never after today", () => {
    expect(toDateDay(100, 102, 105)).toBe(102); // a Friday's deliveries, papers not read yet
    expect(toDateDay(100, 98, 105)).toBe(100); // the MTR behind the papers
    expect(toDateDay(100, 110, 105)).toBe(105); // a delivery dated after today: up to today
    expect(toDateDay(100, null, 105)).toBe(100);
    expect(toDateDay(undefined, 102.5, 105)).toBe(102);
    expect(toDateDay(undefined, null, 105)).toBeUndefined();
  });

  it("the fixture (papers to 08-12, MTR to 09-12): the deliveries of 09-12 are counted", () => {
    const mtr = lastMtrDay(inp)!;
    expect([isoOf(rd), isoOf(mtr)]).toEqual(["2026-12-08", "2026-12-09"]);
    const day = toDateDay(rd, mtr, rd + 30)!;
    expect(day).toBe(mtr);
    const delivered = (o: typeof out) => trTrackerRows(o).reduce((s, r) => s + Object.values(r.items).reduce((t, i) => t + i.delivered, 0), 0);
    const toPapers = delivered(out), toMtr = delivered(ENG.computeAll({ ...inp, rd: day, shift: "Shift: Day + Night" }));
    // what the MTR holds on 09-12 for the TX items is now counted, nothing else moves the sum down
    expect(toMtr).toBeGreaterThan(toPapers);
  });
});

describe("one rule for a meter box's pieces a box (#276)", () => {
  it("every part of the table is a part the meter-box plan names", () => {
    for (const p of MB_PIECES) expect(MBP).toContain(p.planPart);
    expect(mbPiecesOfPlanPart("HNG COV")).toBe(3);
    expect(mbPiecesOfPlanPart("BODY")).toBe(1);
  });
});
