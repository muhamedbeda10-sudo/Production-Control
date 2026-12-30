import { fixOf } from "@/components/logChange";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ENG, orderPartsOf, type Cell, type LogCheck, type OrderParts, type TrackInputs, type TrackOutput } from "./engine";
import { voidedCells } from "./inputs";
import { attFixedCells, attFixedFields, attFixIssue, attEntries, attFixOf, fixedFields, fixedLogCells, lineOfLog, logEntries, logFixOf, movedSince, movedMos, movedStages, rowLines, rowSubject, trackRowChanges, trackRowSentence, zeroEntries, type LogSourceRow } from "./recordingLog";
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
    for (const l of ["USS", "PSS", "LSS"]) expect(lineOfLog(["", "", "", "", "FG-LIB-PSC-1"], l)).toBe("LV");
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

describe("Change history sentences of recorded rows", () => {
  const c: Cell[] = [46364, "Day", "Cutting", "Punch 3", "FG-X", "BODY", 4, "", "", "SF01/MO/1", ""];
  it("papers, voids, put-backs, fixes, attendance", () => {
    expect(trackRowSentence({ action: "insert", subject: "SF01/MO/1", changed: [], before: null, after: c })).toBe("Recorded 4 × BODY at Cutting (Punch 3), 2026-12-08 Day");
    expect(trackRowSentence({ action: "update", subject: "SF01/MO/1", changed: ["voided"], before: { cells: c }, after: { cells: c, voided: true, reason: "twice" } })).toBe("Voided the record of 4 × BODY at Cutting (Punch 3), 2026-12-08 Day");
    // extra work: its kind before and after (#1327)
    const x = (kind: string) => [46364, "Day", "TR", "Painting", "", "Logo plate", 6, kind, "", "from a.jpg"];
    const kindChange = { action: "update", subject: "Extra work 2026-12-08 Day Logo plate", changed: ["kind"], before: { cells: x("Other") }, after: { cells: x("Scrap") } };
    expect(trackRowSentence(kindChange)).toMatch(/^Fixed the record of Extra work \S+ Day: 6 × Logo plate, Other$/);
    expect(trackRowChanges(kindChange)).toEqual([{ label: "Kind", from: "Other", to: "Scrap" }]);
    expect(trackRowSentence({ action: "update", subject: "SF01/MO/1", changed: ["restored"], before: { cells: c, voided: true }, after: { cells: c } })).toMatch(/^Put back/);
    const fixed = [...c]; fixed[6] = 6;
    expect(trackRowSentence({ action: "update", subject: "SF01/MO/1", changed: ["qty"], before: { cells: c }, after: { cells: fixed } })).toMatch(/^Fixed the record of 4 × BODY/);
    expect(trackRowChanges({ subject: "SF01/MO/1", changed: ["qty"], before: { cells: c }, after: { cells: fixed } })).toEqual([{ label: "Qty", from: "4", to: "6" }]);
    expect(trackRowSentence({ action: "insert", subject: "Attendance 2026-12-08 Day Welding TX", changed: [], before: null, after: [46364, "Day", "Welding TX", 7, 1] })).toBe("Recorded the attendance of 2026-12-08 Day Welding TX: present 7, absent 1");
  });

  it("a stored row as Change history hands it over ({ cells }, lib/server/audit.ts view) reads the same", () => {
    expect(trackRowSentence({ action: "insert", subject: "SF01/MO/1", changed: [], before: null, after: { cells: c } })).toBe("Recorded 4 × BODY at Cutting (Punch 3), 2026-12-08 Day");
    expect(trackRowSentence({ action: "insert", subject: "SF01/MO/1", changed: [], before: null, after: { cells: c, file: "cut.jpg" } })).toBe("Recorded 4 × BODY at Cutting (Punch 3), 2026-12-08 Day — from cut.jpg");
    const line: Cell[] = ["TX", "14001E11M11", "Core", 2, "Beam lower", 2];
    expect(trackRowSentence({ action: "update", subject: "Parts map 14001E11M11 · Core #2", changed: ["voided"], before: { cells: line }, after: { cells: line, voided: true } })).toBe("Voided a line of the parts map: 14001E11M11 · Core #2 Beam lower");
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
    key: "k", line: "TX", mo: "PF01/MO/1", soi: "", fgBom: "", month: "", plannedQty: 30, status: "", bom: "M", outside: [],
    components: [{ component: "Tank", stages: [{ stage: "Cutting", plan: 30, done: sets, left: 30 - sets, nextUnit: null, madeDay: 0, madeNight: 0,
      parts: done.map((d, i) => ({ no: i + 1, name: "", key: true, perUnit: 1, needed: 30, done: d, left: Math.max(30 - d, 0), next: i === 1 && sets < 30 ? sets + 1 - d : 0, missing: false, loose: 0 })) }] }],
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

describe("an attendance row fixed on the Log (ADR 0120)", () => {
  const cells = [46370, "Day", "Welding TX", 12, 1, "", 2, 4, 1, "from a.jpg"];
  it("starts from the row's own figures and writes them back in their columns", () => {
    const f = attFixOf(cells);
    expect(f).toEqual({ present: 12, absent: 1, vacation: null, rental: 2, overtime: 4, leadman: 1, note: "from a.jpg" });
    const after = attFixedCells(cells, { ...f, present: 13, vacation: 0, note: " fixed " });
    expect(after).toEqual([46370, "Day", "Welding TX", 13, 1, 0, 2, 4, 1, "fixed"]);
    expect(attFixedFields(cells, after)).toEqual(["present", "vacation", "note"]);
  });
  it("refuses no figure at all and a figure out of range", () => {
    const none = { present: null, absent: null, vacation: null, rental: null, overtime: null, leadman: null, note: "" };
    expect(attFixIssue(none)).toBe("no figures");
    expect(attFixIssue({ ...none, present: -1 })).toMatch(/^figures must be whole numbers/);
    expect(attFixIssue({ ...none, present: 2.5 })).toMatch(/^figures must be whole numbers/);
    expect(attFixIssue({ ...none, present: 0 })).toBeNull();
  });
});

describe("a row changed by someone else after the page was read (#1291)", () => {
  it("is said with the figure it holds now; a row that did not move passes", () => {
    const row = logFixOf([46370, "Day", "Cutting", "M1", "FG-1", "Part A", 40, "", "", "MO-1", ""]);
    expect(movedSince(row, { ...row })).toBeNull();
    expect(movedSince({ ...row, qty: 41 }, row)).toMatch(/quantity is 41 now/);
    const att = attFixOf([46370, "Day", "Welding TX", 12, 1, "", 2, 4, 1, "x"]);
    expect(movedSince({ ...att, absent: null }, att)).toMatch(/absent is empty now/);
  });
  it("a page's row reads as the server's on every recorded row, so an unchanged row is never refused", () => {
    const i = inp(), src = (r: Cell[], n: number) => ({ id: n, rowNo: n, cells: r, origin: "app", recordingId: null, voidedAt: null, voidedBy: null, voidReason: null }) as unknown as Parameters<typeof attEntries>[0][number];
    const log = i.log.map(src), checks = log.map(() => ({ check: "✓", line: "", placements: [], placed: "" })) as unknown as Parameters<typeof logEntries>[1];
    expect(logEntries(log, checks).flatMap((e, n) => movedSince(logFixOf(log[n].cells as Cell[]), fixOf(e)) ?? [])).toEqual([]);
    expect(attEntries(i.att.map(src)).flatMap((a, n) => movedSince(attFixOf(i.att[n]), a) ?? [])).toEqual([]);
  });
});
