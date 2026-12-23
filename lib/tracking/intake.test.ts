import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ENG, type Cell, type TrackInputs } from "./engine";
import { fromRows, inputsOfFile, toRows } from "./inputs";
import { APP_ROW0, attCells, paperFlags, attIssues, intakeVocab, logCells, logDraftOf, logIssues, TYPED_NOTE, attKeyOf, typedAttCells, typedAttIssue, type AttDraft, type LogDraft, type TypedAtt } from "./intake";

// The AI intake of the production report: a read row checked against the sheet's lists and recorded in the sheet's
// own Log / Attendance columns, so the engine counts it like a typed row (fixture: the live sheet of 09-12).
const fixture: TrackInputs = inputsOfFile(JSON.parse(gunzipSync(readFileSync(new URL("../../tests/fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url))).toString("utf8")));
const v = intakeVocab(fixture, { open: [{ mo: "SF01/MO/16503-001", bom: "8567020", fg: "FG-SUSA-8567020" }] }); // the draft row's order, open
const TODAY = "2026-12-09";
const NOW = { today: TODAY, hhmm: "21:00" }; // both shifts of the day have begun

const draft = (p: Partial<LogDraft> = {}): LogDraft => ({ date: "2026-12-09", shift: "Day", stage: "Cutting", machine: "Punch 2", fg: "FG-SUSA-8567020", part: "ENCLOSURE", qty: 2, partsNo: "", mo: "SF01/MO/16503-001", bom: "", note: "", sure: true, file: 0, ...p });
const attDraft = (p: Partial<AttDraft> = {}): AttDraft => ({ date: "2026-12-09", shift: "Day", dept: "Welding TX", present: 12, absent: 1, vacation: 0, rental: 2, overtime: 4, leadman: 1, note: "", sure: true, file: 0, ...p });

describe("intake lists", () => {
  it("come from Plant setup and the library (ADR 0083); MOs, BOMs and FGs only from the open orders given", () => {
    expect(v.stages).toContain("Cutting");
    expect(v.stages).toContain("Shot Blasting");
    expect(v.machines).toContain("Bodor 1 (B4-09)");
    expect(v.depts).toHaveLength(16);
    expect(v.parts).toEqual(expect.arrayContaining(["Core", "Tank", "BODY", "HNG COV", "ENCLOSURE"]));
    expect(intakeVocab(fixture).mos).toBeNull();
    expect(intakeVocab(fixture, { open: [{ mo: "PF01/MO/1", bom: "12007E17M15", fg: "FG-12007" }] })).toMatchObject({ mos: ["PF01/MO/1"], boms: ["12007E17M15"], fgs: ["FG-12007"] });
  });

});

describe("a paper row", () => {
  it("is blocked when it cannot be counted, and flagged when it needs a look", () => {
    expect(logIssues(draft(), v, NOW)).toEqual({ block: [], warn: [] });
    expect(logIssues(draft({ qty: 0, stage: "Sawing", date: "2026-12-10", shift: "" }), v, NOW).block).toEqual(["date in the future", "no shift", "stage not in the list", "quantity must be a whole number above 0"]);
    expect(logIssues(draft({ partsNo: "1, 3-5" }), v, NOW).block).toEqual([]);
    expect(logIssues(draft({ partsNo: "one" }), v, NOW).block).toEqual(["parts # not readable (e.g. 1, 3-5)"]);
    expect(logIssues(draft({ mo: "PF01/MO/99999", machine: "Laser 9", sure: false }), v, NOW).warn).toEqual(["machine not in the list", "MO not open in the plan", "hard to read: check it"]);
    // open orders not known (the Plan Tracker's run failed): the MO and FG are not checked rather than all flagged
    expect(logIssues(draft({ mo: "PF01/MO/99999", fg: "FG-NONE" }), intakeVocab(fixture), NOW).warn).toEqual([]);
    expect(attIssues(attDraft(), v, NOW)).toEqual({ block: [], warn: [] });
    expect(attIssues(attDraft({ dept: "Kitchen", present: -1 }), v, NOW).block).toEqual(["department not in the list", "figures must be whole numbers from 0 to 999"]);
  });

  it("is recorded in the sheet's columns, and a row already in is caught", () => {
    const last = fixture.log[fixture.log.length - 1];
    const same = draft({ date: "2026-12-08", machine: String(last[3]), part: String(last[5]), qty: Number(last[6]) });
    const cells = logCells(same, "paper.jpg");
    expect(cells.slice(0, 7)).toEqual(last.slice(0, 7));
    expect(cells[7]).toBe("from paper.jpg");
    expect(cells[9]).toBe("SF01/MO/16503-001");
    expect(logCells(draft({ sure: false, note: "smudged" }), "a.pdf")[7]).toBe("smudged · from a.pdf · conf Low");
    expect(logCells(draft(), "")[7]).toBe("typed in the app");
    // the reason a row goes past the stage before it is kept in its note (#401), and taken from the browser trimmed and capped
    expect(logCells(draft(), "a.jpg", "cut on paper 12")[7]).toBe("ahead of the stage before: cut on paper 12 · from a.jpg");
    expect(logDraftOf({ ...draft(), ahead: `  ${"x".repeat(250)} ` }).ahead).toHaveLength(200);
    expect(logDraftOf({ ...draft(), ahead: "   " })).not.toHaveProperty("ahead");
    expect(attCells(attDraft(), "f.xlsx")).toEqual([46365, "Day", "Welding TX", 12, 1, 0, 2, 4, 1, "from f.xlsx"]);
    // the last sheet row, read again with its own parts #, MO and BOM: already recorded
    const again = logCells(draft({ date: "2026-12-08", shift: last[1] as "Day", stage: String(last[2]), machine: String(last[3]), fg: String(last[4]), part: String(last[5]), qty: Number(last[6]), partsNo: String(last[8] ?? ""), mo: String(last[9] ?? ""), bom: String(last[10] ?? "") }), "paper.jpg");
    const dup = paperFlags(fixture, [again, logCells(draft({ qty: 99 }), "")], [attCells(attDraft({ date: "2026-12-08" }), ""), attCells(attDraft({ date: "2026-12-08", dept: "Welding TX" }), "")]);
    expect(dup.log[0]?.why).toEqual(["already recorded"]);
    expect(dup.log[1]).toBeNull();
    // another paper's row of that department shift adds up (ADR 0120): only a figure typed on Shifts is caught, to replace
    expect(!!dup.att[0]).toBe(fixture.att.some((r) => r[0] === 46364 && r[1] === "Day" && r[2] === "Welding TX" && r[9] === TYPED_NOTE));
    expect(dup.att[1]).toMatchObject({ again: true, why: ["this department's shift is twice in this review"] }); // a question, not a refusal (ADR 0133)
    const twice = paperFlags(fixture, [logCells(draft({ qty: 7 }), "a.jpg"), logCells(draft({ qty: 7 }), "a.pdf")], []);
    expect(twice.log.map((f) => f?.why ?? null)).toEqual([null, ["twice in this review"]]);
  });

  it("is counted by the engine like a typed row, after the sheet's rows", () => {
    const { meta, rows } = toRows(fixture);
    const add: Cell[][] = [logCells(draft({ qty: 3 }), "p.jpg")];
    const withApp = fromRows(meta, [...rows, ...add.map((cells, i) => ({ tab: "log" as const, rowNo: APP_ROW0 + i, cells }))], fixture.settings);
    expect(withApp.log).toHaveLength(fixture.log.length + 1);
    expect(withApp.log[withApp.log.length - 1][0]).toBe(46365);
    expect(ENG.logDays(withApp)[0]).toBe(46365);
    expect(ENG.logDays(fixture)).not.toContain(46365);
  });
});

describe("Record papers: the Hegstar angle sheet (Beda 09-12 17:00)", () => {
  const row = (o: Partial<LogDraft>): LogDraft => ({ date: TODAY, shift: "Day", stage: "Cutting", machine: "Hegstar", fg: "", part: "Hook (Standard)", qty: 29, partsNo: "", mo: "", bom: "", note: "", sure: true, file: 0, ...o });
  it("a Cutting row with no machine is stopped (which machine would it go to?); other stages may have none", () => {
    expect(logIssues(row({ machine: "" }), v, NOW).block).toContain("no machine");
    expect(logIssues(row({ machine: "", stage: "Painting" }), v, NOW).block).not.toContain("no machine");
  });
});

describe("attendance typed on Shifts: the engine's att row", () => {
  const dept = v.depts[0];
  const t: TypedAtt = { date: "2026-12-08", shift: "Day", dept, present: 12, absent: 1, overtime: null };

  it("writes the same att columns as a paper read, keeping what it does not type", () => {
    const was: Cell[] = [1, "Day", dept, 9, 0, 2, 1, 4, "Ali", "from a paper"];
    const c = typedAttCells(t, was);
    expect(c.slice(1, 5)).toEqual(["Day", dept, 12, 1]);
    expect(c.slice(5, 7)).toEqual([2, 1]); // vacation, rental kept
    expect(c[7]).toBe(""); // overtime cleared when left blank
    expect(c[8]).toBe("Ali");
    expect(typedAttCells(t)[5]).toBe("");
    expect(c[0]).toBe(typedAttCells(t)[0]);
    expect(typeof c[0]).toBe("number");
    expect(c[9]).toBe(TYPED_NOTE); // what the Shifts form labels "Typed"
    expect(typedAttCells({ ...t, present: null })[3]).toBe(""); // a cleared Present
  });

  it("one key per day, shift and department, whatever the case, spaces or time of day", () => {
    const c = typedAttCells(t);
    expect(attKeyOf([Number(c[0]) + 0.5, " day ", ` ${dept.toUpperCase()} `, 3])).toBe(attKeyOf(c));
    expect(attKeyOf(typedAttCells({ ...t, shift: "Night" }))).not.toBe(attKeyOf(c));
  });

  it("the engine counts a typed row like a paper row", () => {
    const other = fixture.att.filter((r) => !(r[1] === "Day" && r[2] === dept && r[0] === typedAttCells(t)[0]));
    const out = ENG.computeAll({ ...fixture, att: [...other, typedAttCells(t)] });
    const plain = ENG.computeAll({ ...fixture, att: [...other, attCells({ ...attDraft(), date: t.date, shift: t.shift, dept, present: 12, absent: 1, vacation: null, rental: null, overtime: null, leadman: null }, "x")] });
    expect(JSON.stringify(out.dash.raw)).toBe(JSON.stringify(plain.dash.raw));
  });

  it("refuses a bad day, shift, line or figure", () => {
    expect(typedAttIssue(t, v.depts, NOW)).toBeNull();
    expect(typedAttIssue({ ...t, date: "2026-12-10" }, v.depts, NOW)).toMatch(/not come/);
    expect(typedAttIssue({ ...t, date: "08-12" }, v.depts, NOW)).toBe("no date");
    expect(typedAttIssue({ ...t, shift: "Evening" as never }, v.depts, NOW)).toBe("no shift");
    expect(typedAttIssue({ ...t, dept: "Nowhere" }, v.depts, NOW)).toMatch(/not in the attendance list/);
    expect(typedAttIssue({ ...t, present: -1 }, v.depts, NOW)).toMatch(/whole numbers/);
    expect(typedAttIssue({ ...t, overtime: 1.5 }, v.depts, NOW)).toMatch(/whole numbers/);
  });
});
