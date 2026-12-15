import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ENG, orderPartsOf, type Cell, type LogCheck, type OrderParts, type TrackInputs, type TrackOutput } from "./engine";
import { voidedCells } from "./inputs";
import { attDeptOf, daySummary, fixedFields, fixedLogCells, lineOfLog, logEntries, movedMos, movedStages, rowLines, rowSubject, trackRowChanges, trackRowSentence, zeroEntries, type LogSourceRow } from "./recordingLog";
import { zeroCells } from "./zeroPapers";

// H4: the Log, fix / void. A void is a blank row in the row's place: every figure equals a run in which the row was never
// recorded, and putting it back gives the run before the void (compared on the engine's outputs, not screens).
const inp = (): TrackInputs => JSON.parse(gunzipSync(readFileSync(new URL("../../tests/fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url))).toString("utf8"));
// the outputs that carry no row numbers (lsx / det / logIJ / src, result.logChecks and the production report's records'
// logRow cite rows by their place, which a removal shifts)
const FIGURES = ["result", "plans", "dash", "dr", "dl", "ms", "mc", "pr", "gaps"] as const;
const unplaced = (r: TrackOutput["result"]) => ({ ...r, logChecks: undefined, production: { ...r.production, records: r.production.records.map((x) => ({ ...x, logRow: undefined })) } });
const figs = (o: TrackOutput) => JSON.stringify(FIGURES.map((k) => (k === "result" && o.result ? unplaced(o.result) : (o as Record<string, unknown>)[k])));

describe("a voided row counts as never recorded (H4)", () => {
  for (const [tab, k] of [["log", 1100], ["log", 40], ["att", 100]] as const) {
    it(`${tab} row ${k}: void = removed; put back = as before`, () => {
      const base = inp(), removed = inp(), voided = inp();
      removed[tab].splice(k, 1);
      voided[tab][k] = voidedCells(voided[tab][k]);
      const ob = ENG.computeAll(base), or = ENG.computeAll(removed), ov = ENG.computeAll(voided);
      expect(figs(ov)).toBe(figs(or));
      expect(figs(ob)).not.toBe(figs(ov)); // the row did count
      const back = inp(); back[tab][k] = [...base[tab][k]];
      expect(figs(ENG.computeAll(back))).toBe(figs(ob));
    }, 30_000); // four full engine runs: ~7 s on CI
  }
  it("a void keeps every other row in its place (the engine's logIJ stays aligned)", () => {
    const base = inp(), voided = inp();
    voided.log[500] = voidedCells(voided.log[500]);
    const a = ENG.computeAll(base).logIJ as Cell[][], b = ENG.computeAll(voided).logIJ as Cell[][];
    expect(b.length).toBe(a.length);
    expect(b[501]).toEqual(a[501]);
  }, 30_000);
});

describe("the review of a change: the MOs whose figures move", () => {
  it("a qty fix moves its MO, nothing else", () => {
    const base = inp(), fixed = inp();
    const k = base.log.findIndex((r) => r[9] === "SF01/MO/16503-001");
    expect(k).toBeGreaterThanOrEqual(0);
    fixed.log[k] = fixedLogCells(base.log[k], { day: "2026-12-08", shift: String(base.log[k][1]), stage: String(base.log[k][2]), machine: String(base.log[k][3]), fg: String(base.log[k][4]), part: String(base.log[k][5]), qty: Number(base.log[k][6]) + 3, mo: String(base.log[k][9]), bom: String(base.log[k][10] ?? "") }, Number(base.log[k][0]));
    expect(fixedFields(base.log[k], fixed.log[k])).toEqual(["qty"]);
    const moved = movedMos(ENG.computeAll(base), ENG.computeAll(fixed));
    expect(moved.map((m) => m.mo)).toEqual(["SF01/MO/16503-001"]);
  }, 30_000);
  it("a cancelled order (quantity 0) moves to nothing: it is no order any more (ADR 0081)", () => {
    const base = inp(), cut = inp(), P = ENG.PLAN.TX;
    const before = ENG.computeAll(base), o = before.result.orders.find((x) => x.tab === "TX" && Number(x.done) > 0)!;
    cut.plans.TX[cut.plans.TX.findIndex((r) => r[P.key] === o.key)][P.qty] = 0;
    expect(movedMos(before, ENG.computeAll(cut))).toContainEqual({ mo: String(o.mo), line: String(o.lineLabel), was: { done: Number(o.done), status: String(o.planStatus) }, now: { done: 0, status: "" } });
  }, 30_000);
  it("no change, nothing moves", () => {
    const o = ENG.computeAll(inp());
    expect(movedMos(o, o)).toEqual([]);
  });
});

/** The engine's LogCheck per row, written as [check, line, placed]. */
const cks = (t: [string, string, string, string?][]): LogCheck[] => t.map(([check, line, placed, mo]) => ({ check, line, placed, placements: mo ? [{ mo, mos: [mo], units: null }] : [], byUnits: false }));
const src = (id: number, rowNo: number, cells: Cell[], extra: Partial<LogSourceRow> = {}): LogSourceRow => ({ id, rowNo, cells, origin: "app", recordedBy: "Beda", recordedAt: new Date("2026-12-10T05:00:00Z"), fromFile: "cut.jpg", recordingId: 7, changedAt: null, voidedAt: null, voidedBy: null, voidReason: null, ...extra });

describe("the Log's rows", () => {
  const cells: Cell[] = [46364, "Day", "Cutting", "Punch 3", "FG-SUSA-8567020", "SKID BASE", 1, "note", "", "SF01/MO/16503-001", ""];
  it("reads a production row with the MO the engine placed it on, in rowNo order", () => {
    const [a, b] = logEntries([src(2, 1_000_001, cells), src(1, 5, cells, { origin: "sheet", recordingId: null })], cks([["✓", "USS", "SF01/MO/1 ×1"], ["✓", "USS", "SF01/MO/16503-001 ×1"]]));
    expect(a).toMatchObject({ id: 1, day: "2026-12-08", placed: "SF01/MO/1 ×1", placedOk: true, origin: "sheet", line: "LV" });
    expect(b).toMatchObject({ id: 2, placed: "SF01/MO/16503-001 ×1", source: "cut.jpg", recording: 7 });
  });
  it("links only an MO: the row's own, else the one the engine placed it on; '✓ · …' is accepted", () => {
    const noMo = [...cells]; noMo[9] = "";
    const [a, b] = logEntries([src(1, 1, noMo), src(2, 2, noMo)], cks([["✓ · pieces only: no FG (standard part)", "LV", "pieces only · not on the plan"], ["✓", "TX", "PF01/MO/44762 · unit not complete yet", "PF01/MO/44762"]]));
    expect(a).toMatchObject({ placedMo: "", placedOk: true });
    expect(b.placedMo).toBe("PF01/MO/44762");
  });
  it("a voided row shows no placement and who voided it", () => {
    const [e] = logEntries([src(1, 1, cells, { voidedAt: new Date("2026-12-10T06:00:00Z"), voidedBy: "Beda", voidReason: "read twice" })], cks([["✓", "USS", "x"]]));
    expect(e.placed).toBe("");
    expect(e.voided).toMatchObject({ by: "Beda", reason: "read twice" });
  });
  it("a row's line: the engine's word, else its FG, else its machine", () => {
    expect(lineOfLog(cells, "TX")).toBe("TR");
    expect(lineOfLog(["", "", "", "GF", "", "Logo plate"], "")).toBe("LV");
    expect(lineOfLog(["", "", "", "Bodor 1", "FG-10017"], "")).toBe("TR");
  });
  it("a row's lines for the Log's fix / void (#635): the MO's plan, else the FG; attendance by its shop; else none", () => {
    const mos = new Map([["16503-001", "MB" as const]]);
    expect(rowLines("log", cells, mos)).toEqual(["MB"]);                                     // its MO's plan wins
    expect(rowLines("log", ["", "", "", "Bodor 1", "FG-10017", "", "", "", "", "SF01/MO/99999-001"], mos)).toEqual(["TR"]);
    expect(rowLines("log", ["", "", "", "GF", "", "Logo plate"], mos)).toEqual([]);          // nothing says
    expect(rowLines("att", [46364, "Day", "Welding TX", 7], mos)).toEqual(["TR"]);
    expect(rowLines("att", [46364, "Night", "Welding USS/LV", 7], mos)).toEqual(["LV", "MB"]);
  });
  it("a Change history subject: the MO, else the stage and day; attendance by day, shift and department", () => {
    expect(rowSubject("log", cells)).toBe("SF01/MO/16503-001");
    expect(rowSubject("att", [46364, "Day", "Welding TX", 7])).toBe("Attendance 2026-12-08 Day Welding TX");
  });
});

describe("the Log's No production rows (#335)", () => {
  it("reads a tick from Shifts with who ticked it, and an untick as voided", () => {
    const [a, b] = zeroEntries([
      src(4, 1_000_001, zeroCells("2026-12-09", "Night", "Painting"), { fromFile: "ticked on Shifts", recordingId: null }),
      src(5, 3, [46365, "Day", "Welding TX", "TX"], { origin: "sheet", recordingId: null, voidedAt: new Date("2026-12-10T06:00:00Z"), voidedBy: "Beda", voidReason: "No production unticked on Shifts" }),
    ]);
    expect(a).toMatchObject({ id: 4, day: "2026-12-09", shift: "Night", dept: "Painting", line: "", origin: "app", source: "ticked on Shifts", recording: null, voided: null });
    expect(b).toMatchObject({ day: "2026-12-09", line: "TX", origin: "sheet", source: "the planning sheet", voided: { by: "Beda", reason: "No production unticked on Shifts" } });
  });
});

describe("the Day summary: by department and machine, with who was there", () => {
  it("puts production under its attendance department, and voided rows out", () => {
    const rows = logEntries([
      src(1, 1, [46364, "Day", "Cutting", "Bodor 1 (B4-09)", "TX-14002", "Tank", 48]),
      src(2, 2, [46364, "Day", "Cutting", "Bodor 1 (B4-09)", "TX-14002", "Core", 2]),
      src(3, 3, [46364, "Day", "Cutting", "GF", "FG-LV-B-DMB-000002", "BODY", 30]),
      src(4, 4, [46364, "Day", "Welding", "", "TX-14002", "Tank", 5], { voidedAt: new Date() }),
    ], cks([["✓", "TX", ""], ["✓", "TX", ""], ["✓", "MB", ""], ["✓", "TX", ""]]));
    const att = [{ id: 9, day: "2026-12-08", shift: "Day", dept: "Laser Cutting TX", present: 3, absent: 0, overtime: 2, note: "", origin: "app" as const, by: null, at: null, source: "att.jpg", recording: null, voided: null }];
    const s = daySummary(rows, att);
    expect(s.map((d) => `${d.line}|${d.dept}|${d.machines.map((m) => `${m.machine}=${m.qty}`).join(",")}|${d.att.length}`)).toEqual([
      "TR|Laser Cutting TX|Bodor 1 (B4-09)=50|1",
      "LV|Laser Cutting LV/MB|GF=30|0",
    ]);
    expect(attDeptOf({ stage: "Cutting", machine: "Punch 2", line: "LV", part: "" })).toBe("Punching LV/MB");
    expect(daySummary(rows, att, "Night")).toEqual([]);
  });
  it("a department both lines share is one card, with its attendance (LV shot blast under Shot Blasting)", () => {
    const rows = logEntries([src(1, 1, [46364, "Day", "Shot Blasting", "", "FG-SUSA-8567020", "ENCLOSURE", 3])], cks([["✓", "LV", ""]]));
    const att = [{ id: 9, day: "2026-12-08", shift: "Day", dept: "Shot Blasting", present: 2, absent: 0, overtime: 0, note: "", origin: "app" as const, by: null, at: null, source: "", recording: null, voided: null }];
    expect(daySummary(rows, att).map((d) => `${d.line}|${d.dept}|${d.machines.length}|${d.att.length}`)).toEqual(["TR|Shot Blasting|1|1"]);
  });
  it("a department shift ticked No production shows on its card, by the Shift pick; an untick does not (#338)", () => {
    const zero = zeroEntries([
      src(1, 1, zeroCells("2026-12-08", "Night", "USS/MB Painting"), { recordingId: null }),
      src(2, 2, zeroCells("2026-12-08", "Day", "Bending TX"), { recordingId: null, voidedAt: new Date() }),
      src(3, 3, zeroCells("2026-12-08", "Day", "Shot Blasting"), { recordingId: null }),
    ]);
    const att = [{ id: 9, day: "2026-12-08", shift: "Day", dept: "Shot Blasting", present: 2, absent: 0, overtime: 0, note: "", origin: "app" as const, by: null, at: null, source: "", recording: null, voided: null }];
    const card = (s: ReturnType<typeof daySummary>) => s.map((d) => `${d.line}|${d.dept}|${d.att.length}|${d.idle.join("+")}`);
    expect(card(daySummary([], att, "", zero))).toEqual(["TR|Shot Blasting|1|Day", "LV|USS/MB Painting|0|Night"]);
    expect(card(daySummary([], att, "Night", zero))).toEqual(["LV|USS/MB Painting|0|Night"]);
  });
});

describe("Change history sentences of recorded rows", () => {
  const c: Cell[] = [46364, "Day", "Cutting", "Punch 3", "FG-X", "BODY", 4, "", "", "SF01/MO/1", ""];
  it("papers, voids, put-backs, fixes, attendance", () => {
    expect(trackRowSentence({ action: "insert", subject: "SF01/MO/1", changed: [], before: null, after: c })).toBe("Recorded 4 × BODY at Cutting (Punch 3), 2026-12-08 Day");
    expect(trackRowSentence({ action: "update", subject: "SF01/MO/1", changed: ["voided"], before: { cells: c }, after: { cells: c, voided: true, reason: "twice" } })).toBe("Voided the record of 4 × BODY at Cutting (Punch 3), 2026-12-08 Day");
    expect(trackRowSentence({ action: "update", subject: "SF01/MO/1", changed: ["restored"], before: { cells: c, voided: true }, after: { cells: c } })).toMatch(/^Put back/);
    const fixed = [...c]; fixed[6] = 6;
    expect(trackRowSentence({ action: "update", subject: "SF01/MO/1", changed: ["qty"], before: { cells: c }, after: { cells: fixed } })).toMatch(/^Fixed the record of 4 × BODY/);
    expect(trackRowChanges({ subject: "SF01/MO/1", changed: ["qty"], before: { cells: c }, after: { cells: fixed } })).toEqual([{ label: "Qty", from: "4", to: "6" }]);
    expect(trackRowSentence({ action: "insert", subject: "Attendance 2026-12-08 Day Welding TX", changed: [], before: null, after: [46364, "Day", "Welding TX", 7, 1] })).toBe("Recorded the attendance of 2026-12-08 Day Welding TX: present 7, absent 1");
  });

  it("a stored row as Change history hands it over ({ cells }, lib/server/audit.ts view) reads the same", () => {
    expect(trackRowSentence({ action: "insert", subject: "SF01/MO/1", changed: [], before: null, after: { cells: c } })).toBe("Recorded 4 × BODY at Cutting (Punch 3), 2026-12-08 Day");
    expect(trackRowSentence({ action: "insert", subject: "SF01/MO/1", changed: [], before: null, after: { cells: c, file: "cut.jpg" } })).toBe("Recorded 4 × BODY at Cutting (Punch 3), 2026-12-08 Day — from cut.jpg");
    expect(trackRowSentence({ action: "insert", subject: "Plan Dec-2026 PF01/MO/52035-001", changed: [], before: null, after: { cells: c, file: "12-2026 Rev_2.0.xlsx" } })).toBe("Added the plan order Dec-2026 PF01/MO/52035-001 — from 12-2026 Rev_2.0.xlsx");
    expect(trackRowSentence({ action: "insert", subject: "Attendance 2026-12-08 Day Welding TX", changed: [], before: null, after: { cells: [46364, "Day", "Welding TX", 7, 1] } })).toMatch(/present 7, absent 1$/);
  });

  it("a plan order's change shows its quantity and remark before and after; attendance has no field list", () => {
    const was: Cell[] = Array(56).fill(""), now = [...was]; was[14] = 25; now[14] = 0; now[54] = "25 Units shifted to Jan";
    expect(trackRowChanges({ subject: "Plan Dec-2026 PF01/MO/49412", changed: ["Quantity", "Remarks"], before: { cells: was }, after: { cells: now } }))
      .toEqual([{ label: "Quantity", from: "25", to: "0" }, { label: "Remarks", from: "—", to: "25 Units shifted to Jan" }]);
    expect(trackRowChanges({ subject: "Attendance 2026-12-08 Day Welding TX", changed: [], before: { cells: c }, after: { cells: c } })).toEqual([]);
  });
});

describe("movedStages (brief 03: the card's sets before and after)", () => {
  const order = (done: number[], sets: number): OrderParts => ({
    key: "k", line: "TX", mo: "PF01/MO/1", soi: "", fgBom: "", month: "", plannedQty: 30, status: "", bom: "M",
    components: [{ component: "Tank", stages: [{ stage: "Cutting", plan: 30, done: sets, left: 30 - sets, nextUnit: null,
      parts: done.map((d, i) => ({ no: i + 1, name: "", key: true, perUnit: 1, needed: 30, done: d, left: Math.max(30 - d, 0), next: i === 1 && sets < 30 ? sets + 1 - d : 0, missing: false })) }] }],
  });
  it("30 sets of six parts: 20,15,20,20,20,20 + 10 each = 15 -> 25 sets, part 2 short", () => {
    const [m] = movedStages([order([20, 15, 20, 20, 20, 20], 15)], [order([30, 25, 30, 30, 30, 30], 25)]);
    expect([m.was, m.now, m.left]).toEqual([15, 25, 5]);
    expect(m.parts.map((p) => [p.no, p.was, p.now])).toEqual([[1, 20, 30], [2, 15, 25], [3, 20, 30], [4, 20, 30], [5, 20, 30], [6, 20, 30]]);
    expect(m.parts[1].next).toBe(1);
  });
  it("a replay that changes nothing moves nothing", () => {
    expect(movedStages([order([30, 25, 30, 30, 30, 30], 25)], [order([30, 25, 30, 30, 30, 30], 25)])).toEqual([]);
  });
  it("pieces beyond the order's need are shown as excess", () => {
    const [m] = movedStages([order([30, 30, 30, 30, 30, 30], 30)], [order([34, 30, 30, 30, 30, 30], 30)]);
    expect(m.parts).toEqual([expect.objectContaining({ no: 1, was: 30, now: 34, excess: 4 })]);
  });
});

describe("the card's engine preview on real inputs", () => {
  it("has one check per Log row, so a paper's new rows are the last checks", () => {
    const i = inp(), out = ENG.computeAll({ ...i, rd: ENG.logDays(i)[0], shift: "" });
    expect(out.result.logChecks.length).toBe(i.log.length);
    expect(movedStages(orderPartsOf(out), orderPartsOf(out))).toEqual([]);
  });
});
