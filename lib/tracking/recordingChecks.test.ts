import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ENG, type Cell, type TrackInputs } from "./engine";
import { voidedCells } from "./inputs";
import { overPlanOf } from "./paperChecks";
import { serialOf } from "@/lib/domain/dates";
import {
  attCells, attDraftOf, attIssues, attRepeat, noteMachines, dayBefore, flagStops, intakeVocab, logCells, logDraftOf, logIssues, paperFlags, shiftDay, shiftStarted,
  typedAttIssue, PAPER_AGAIN, TYPED_NOTE, type AttDraft, type LogDraft,
} from "./intake";

// Recording correctness (audit 10-12: LOG-1, LOG-3, LOG-4, LOG-9, AI-5): what Record papers flags, refuses and moves,
// on the sheet's last state shipped with the app (data/tracking/sheet-final-2026-12-09.json.gz), both lines.
const inp = JSON.parse(gunzipSync(readFileSync(new URL("../../data/tracking/sheet-final-2026-12-09.json.gz", import.meta.url))).toString("utf8")) as TrackInputs;
const v = intakeVocab(inp);
const NOW = { today: "2026-12-10", hhmm: "21:00" };
const EMPTY = { log: [], att: [] };

const tx = (p: Partial<LogDraft> = {}): LogDraft => ({ date: "2026-12-09", shift: "Day", stage: "Cutting", machine: "Bodor 1 (B4-09)", fg: "TX-12006", part: "Core", qty: 8, partsNo: "", mo: "", bom: "", note: "", sure: true, file: 0, ...p });
const lv = (p: Partial<LogDraft> = {}): LogDraft => ({ date: "2026-12-09", shift: "Night", stage: "Cutting", machine: "Punch 2", fg: "FG-SUSA-8567020", part: "ENCLOSURE", qty: 2, partsNo: "", mo: "SF01/MO/16503-001", bom: "", note: "", sure: true, file: 0, ...p });
const att = (p: Partial<AttDraft> = {}): AttDraft => ({ date: "2026-12-09", shift: "Day", dept: "Welding TX", present: 12, absent: 1, vacation: null, rental: null, overtime: 4, leadman: null, note: "", sure: true, file: 0, ...p });
const why = (f: { why: string[] } | null) => (f ? f.why : null);

describe("LOG-1: two lines of one paper are two lines; a paper read again is caught", () => {
  it("part # 1 = 8 and part # 2 = 8 of one Core, and the whole Core of an MO = 8, are three lines (the old key flagged [false, true, true])", () => {
    const rows = [tx({ partsNo: "1" }), tx({ partsNo: "2" }), tx({ mo: "PF01/MO/47000" })].map((r) => logCells(r, "laser.jpg"));
    // the identity before the fix: day, shift, stage, machine, FG, part, qty
    const old = rows.map((c, i) => rows.slice(0, i).some((p) => p.slice(0, 7).join("|") === c.slice(0, 7).join("|")));
    expect(old).toEqual([false, true, true]);
    expect(paperFlags(EMPTY, rows, []).log).toEqual([null, null, null]);
    // recorded, then read again: every line is caught, each by its own parts # / MO
    expect(paperFlags({ log: rows, att: [] }, rows, []).log.map(why)).toEqual([["already recorded"], ["already recorded"], ["already recorded"]]);
  });

  it("catches regrouped parts and keeps different shifts separate", () => {
    const held = { log: [logCells(tx({ partsNo: "1-6" }), "p.jpg")], att: [] };
    const next = [tx({ partsNo: "6, 7" }), tx({ partsNo: "1", shift: "Night" }), tx({ partsNo: "8" })];
    expect(paperFlags(held, next.map((r) => logCells(r, "q.jpg")), []).log.map(why))
      .toEqual([["check repeated parts # 6 with the same quantity"], null, null]);
    expect(logIssues(tx({ partsNo: "١ ٢ ٣ ٤ ٥ ٦" }), v, NOW).block).toEqual([]);
    expect(logIssues(tx({ partsNo: "9007199254740992" }), v, NOW).block).toContain("parts # not readable (e.g. 1, 3-5)");
  });

  it("the same line read again with one figure read differently is a possible re-read (TR and LV)", () => {
    const held = { log: [logCells(tx({ partsNo: "1" }), "a.jpg"), logCells(lv(), "b.jpg")], att: [] };
    const f = paperFlags(held, [logCells(tx({ partsNo: "1", qty: 9 }), "a2.jpg"), logCells(lv({ qty: 3 }), "b2.jpg"), logCells(tx({ partsNo: "2", qty: 9 }), "a2.jpg")], []);
    expect(f.log.map(why)).toEqual([["possible re-read: 8 already recorded on this line"], ["possible re-read: 2 already recorded on this line"], null]);
  });

  it("two lines of one review that differ only in quantity are not a re-read; the same line and quantity twice is", () => {
    const f = paperFlags(EMPTY, [logCells(tx({ qty: 1 }), "p.jpg"), logCells(tx({ qty: 2 }), "p.jpg"), logCells(lv(), "p.jpg"), logCells(lv(), "p.pdf")], []);
    expect(f.log.map(why)).toEqual([null, null, null, ["twice in this review"]]);
  });

  it("tells the same work from another quantity or crew (#1419)", () => {
    const was = { ...EMPTY, log: [logCells(tx(), "a.jpg")], att: [attCells(att({ note: "B4-09" }), "a.jpg")], machines: [{ name: "Bodor 1 (B4-09)", code: "B4-09" }] };
    const same = (l: Partial<LogDraft>, a: Partial<AttDraft>, file = false) => { const f = paperFlags(was, [logCells(tx(l), "b.jpg")], [attCells(att(a), "b.jpg")], { log: [file], att: [file] }); return [!!f.log[0]?.same, !!f.att[0]?.same]; };
    expect(same({}, { note: "B4-09 crew" })).toEqual([true, true]);
    expect(same({ qty: 5 }, {})).toEqual([false, false]);
    expect(same({ qty: 5 }, {}, true)).toEqual([false, true]);
    expect(same({}, { note: "B4-09", present: 3 }, true)).toEqual([true, false]);
  });
  it("a paper recorded before flags each of its rows; a flagged row needs its own tick", () => {
    const f = paperFlags(EMPTY, [logCells(tx(), "p.jpg"), logCells(lv(), "q.jpg")], [attCells(att(), "p.jpg")], { log: [true, false], att: [true] });
    expect(f.log.map(why)).toEqual([[PAPER_AGAIN], null]);
    expect(f.att[0]).toEqual({ why: [PAPER_AGAIN], again: true, replaces: false });
    expect(flagStops(f.log[0], {})).toBe(true);
    expect(flagStops(f.log[0], { anyway: true })).toBe(false);
    expect(flagStops(f.log[1], {})).toBe(false);
  });

  it("on the shipped sheet log, real distinct lines are no longer flagged: 74 groups (106 rows) before, 0 now", () => {
    const rows = inp.log.filter((r) => typeof r[0] === "number" && r[6] !== "" && r[6] !== null);
    const oldKeys = new Map<string, number>();
    for (const r of rows) { const k = r.slice(0, 7).map((c, i) => (i === 0 ? String(Math.floor(c as number)) : String(c ?? "").trim().toLowerCase())).join("|"); oldKeys.set(k, (oldKeys.get(k) ?? 0) + 1); }
    const oldGroups = [...oldKeys.values()].filter((n) => n > 1);
    expect(oldGroups.length).toBe(74);
    expect(oldGroups.reduce((s, n) => s + n - 1, 0)).toBe(106);
    // every row of the log checked as one review: none is "twice", and none against the others is "already recorded"
    expect(paperFlags(EMPTY, rows, []).log.filter(Boolean)).toHaveLength(0);
  });
});

describe("LOG-3 + ADR 0120: a department's shift = the sum of its papers", () => {
  const lvDept = (r: readonly Cell[]) => /uss|lv|mb|meter|panel/i.test(String(r[2]));
  const day = Math.max(...inp.att.filter((r) => typeof r[0] === "number" && lvDept(r)).map((r) => r[0] as number));
  const row = inp.att.find((r) => r[0] === day && lvDept(r))!;
  const run = (a: Cell[][]) => ENG.computeAll({ ...inp, att: a, rd: day, shift: "Shift: Day + Night" }).dash.raw.att as Record<string, [number, number]>;

  it("each paper keeps its own row and the department adds them up (ADR 0120); only a figure typed on Shifts is replaced", () => {
    const before = run(inp.att);
    const other = [...row.slice(0, 9), "from photo2.jpg"] as Cell[];
    // a second paper of that department shift with the same figures: asked about (ADR 0133), counted on top when ticked
    expect(paperFlags({ log: [], att: inp.att }, [], [other]).att[0]).toMatchObject({ again: true, replaces: false });
    expect(run([...inp.att, other]).LV[0]).toBe(before.LV[0] + Number(row[3]));
    expect(before.LV).toEqual([91, 4]);
    // a figure typed on Shifts: flagged, and the paper's row replaces it
    const typed = [...row.slice(0, 9), TYPED_NOTE] as Cell[];
    const f = paperFlags({ log: [], att: [typed] }, [], [other]);
    expect(f.att[0]).toMatchObject({ again: false, replaces: true });
    expect(f.att[0]!.why[0]).toMatch(/^already typed on Shifts: \d+ present, recording this paper's replaces it$/);
    const i = inp.att.indexOf(row);
    const replaced = inp.att.map((r, k) => (k === i ? voidedCells(r) : r));
    expect(run([...replaced, other]).LV).toEqual(before.LV);
  }, 30_000);

  it("two rows of one department's shift in one review: the second asks, both recorded with its tick (TR and LV)", () => {
    const f = paperFlags(EMPTY, [], [attCells(att(), "a"), attCells(att({ present: 9 }), "b"), attCells(att({ dept: String(row[2]), shift: row[1] as "Day" }), "a"), attCells(att({ dept: String(row[2]), shift: row[1] as "Day" }), "b")]);
    expect(f.att.map((x) => x?.again ?? null)).toEqual([null, true, null, true]);
    expect(flagStops(f.att[1], { anyway: true })).toBe(false);
  });
});

describe("ADR 0133: attendance is recorded once", () => {
  const machines = [{ name: "Bodor 1 (B4-09)", code: "B4-09" }, { name: "Bodor 2 (B4-10)" }, { name: "Punch 2" }, { name: "Punch 4 (SMB doors)" }, { name: "GF" }, { name: "Blanking", code: "B4-16" }, { name: "B5-23" }, { name: "B5-29" }, { name: "B5-29 / B5-23" }];
  // a department of each line, two machines of it as a note writes them and as the same machine reads another way
  const LINES = [["TR", "Laser Cutting TX", "B4-09 crew one", "Bodor 1 night crew", "B4-10 crew two"], ["LV", "Bending LV/MB", "B5-23 crew one", "B523 crew one", "B5-29 crew two"], ["MB", "Punching LV/MB", "Punch 2 crew one", "punch-2", "Punch 4 crew two"]] as const;
  const figs = { present: 2, absent: null, vacation: null, rental: null, overtime: 2, leadman: null };
  const cell = (dept: string, note: string, o: Partial<AttDraft> = {}, from = "one.jpg") => attCells(att({ dept, ...figs, note, ...o }), from);
  const ask = (held: Cell[], next: Cell[]) => paperFlags({ log: [], att: [held], machines }, [], [next]).att[0];

  it.each(LINES)("%s, %s", (_line, dept, one, same, two) => {
    const held = cell(dept, one);
    expect(ask(held, cell(dept, one, {}, "two.jpg"))?.why[0]).toMatch(/^possible repeat: .* already recorded for this shift, 2 present$/); // a second photo
    expect(ask(held, cell(dept, one, {}, ""))).toMatchObject({ again: true, replaces: false }); // no photo
    expect(ask(held, cell(dept, same, { present: 3 }))?.again).toBe(true); // the figure corrected, the same machine
    expect(ask(held, cell(dept, "", { absent: 0, rental: 0 }))?.why[0]).toMatch(/the same figures/); // no machine named, a blank = 0
    expect(ask(held, cell(dept, two))).toBeNull(); // another machine's crew of the same size
    expect(ask(held, cell(dept, one, { shift: "Night" }))).toBeNull(); // the other shift
    expect(ask(held, cell(dept, one, { date: "2026-12-08" }))).toBeNull();
    expect(ask(held, cell(dept, "", { present: 5 }))).toBeNull(); // the known limit: another figure, no machine
    expect(ask(cell(dept, "day crew", { present: 5 }, `${one}.jpg`), cell(dept, one))).toBeNull(); // a file's name is no machine
    expect(ask(cell(dept, "", { present: 5 }, `${one}.jpg`), cell(dept, one))).toBeNull();
    // what a person writes after the file's name is the row's own words
    expect(ask(cell(dept, `from b.jpg · ${one}`, { present: 5 }), cell(dept, one))).not.toBeNull();
    expect(ask(cell(dept, `from b.jpg · ${two}`), cell(dept, one))).toBeNull();
  });

  it("a machine is a whole word of the note, listed once under its code or its name", () => {
    const read = (note: string) => [...noteMachines(cell("x", note), machines)];
    expect(read("Blanking day crew one")).toEqual(read("B4-16 day"));
    expect(read("B4-091 / GFX / Punch 22")).toEqual([]);
    expect(read("Angle line crew one")).toEqual(["Angle line"]); // beside B4-09's crew of the same size, off the machine list
    expect(read("GF day crew two, B5-29 / B5-23")).toEqual(["GF", "B5-23", "B5-29"]);
  });

  it("each tick passes its own question only", () => {
    const typed = [...cell("Welding TX", "").slice(0, 9), TYPED_NOTE] as Cell[], paper = cell("Welding TX", "GF one");
    const f = paperFlags({ log: [], att: [typed, paper], machines }, [], [cell("Welding TX", "GF two")]).att[0];
    expect(f).toMatchObject({ again: true, replaces: true });
    expect([{}, { anyway: true }, { replace: true }, { anyway: true, replace: true }].map((t) => flagStops(f, t))).toEqual([true, true, true, false]);
    // one of the two typed on Shifts: it stands for the whole shift, whatever the figures (a put-back)
    expect(attRepeat(typed, cell("Welding TX", "", { present: 9 }), machines)).toMatch(/^a paper is recorded for this shift/);
  });
});

describe("LOG-4: a night paper read the next morning is last night's", () => {
  const morning = { today: "2026-12-10", hhmm: "07:30" };
  it("a shift that has not begun yet today is never the default, and is refused", () => {
    expect(shiftStarted("2026-12-10", "Night", morning)).toBe(false);
    expect(shiftStarted("2026-12-10", "Day", morning)).toBe(true);
    expect(shiftStarted("2026-12-10", "Day", { today: "2026-12-10", hhmm: "06:59" })).toBe(false);
    expect(shiftStarted("2026-12-09", "Night", morning)).toBe(true);
    expect(shiftDay("2026-12-10", "Night", morning)).toBe("2026-12-09");
    expect(shiftDay("2026-12-10", "Night", { today: "2026-12-10", hhmm: "19:00" })).toBe("2026-12-10");
    expect(shiftDay("2026-12-08", "Night", morning)).toBe("2026-12-08");
    expect(dayBefore("2026-12-01")).toBe("2026-11-30");
    expect(logIssues(tx({ date: "2026-12-10", shift: "Night" }), v, morning).block).toEqual(["the Night shift of 2026-12-10 has not started yet (19:00)"]);
    expect(attIssues(att({ date: "2026-12-10", shift: "Night" }), v, morning).block).toEqual(["the Night shift of 2026-12-10 has not started yet (19:00)"]);
    expect(typedAttIssue({ date: "2026-12-10", shift: "Night", dept: "Welding TX", present: 3, absent: null, overtime: null }, v.depts, morning)).toMatch(/has not started yet/);
    expect(typedAttIssue({ date: "2026-12-09", shift: "Night", dept: "Welding TX", present: 3, absent: null, overtime: null }, v.depts, morning)).toBeNull();
  });
});

describe("LOG-9: an impossible calendar day is refused, never moved to another day", () => {
  it("serialOf, the review and the typed attendance", () => {
    expect(serialOf("2026-11-31")).toBeNull();
    expect(serialOf("2026-13-45")).toBeNull();
    expect(serialOf("2026-02-30")).toBeNull();
    expect(serialOf("2026-12-09")).toBe(46365);
    expect(serialOf("2028-02-29")).not.toBeNull();
    expect(logIssues(tx({ date: "2026-13-45" }), v, NOW).block).toEqual(["not a day on the calendar"]);
    expect(attIssues(att({ date: "2026-11-31" }), v, NOW).block).toEqual(["not a day on the calendar"]);
    expect(typedAttIssue({ date: "2026-02-30", shift: "Day", dept: "Welding TX", present: 3, absent: null, overtime: null }, v.depts, NOW)).toBe("no date");
    expect(logCells(tx({ date: "2026-11-31" }), "")[0]).toBe("");
  });
});

describe("REC-1: a date that is not a day blocks its row", () => {
  it("Confirm keeps the unreadable text, so the server blocks it too; a picked day clears it", () => {
    const r = logDraftOf({ ...tx({ date: "" }), unreadDate: "08-12-2026" });
    expect(r.unreadDate).toBe("08-12-2026");
    expect(logIssues(r, v, NOW).block[0]).toMatch(/^date not readable/);
    expect(logIssues({ ...r, date: "2026-12-08", unreadDate: undefined }, v, NOW).block).toEqual([]);
  });
});

describe("AI-5: Confirm types and checks every cell it is sent", () => {
  it("text is text (trimmed, capped), numbers numbers, the shift Day or Night, the rest empty", () => {
    const r = logDraftOf({ date: "2026-12-09", shift: "Evening", stage: "Cutting", machine: { evil: 1 }, fg: ["x"], part: "  Core  ", qty: "5", partsNo: "1".repeat(500), mo: 47000, bom: null, note: "n".repeat(5000), sure: "no", file: "0", anyway: "yes", extra: "dropped" });
    expect(r).toEqual({ date: "2026-12-09", shift: "", stage: "Cutting", machine: "", fg: "", part: "Core", qty: null, partsNo: "1".repeat(61), mo: "", bom: "", note: "n".repeat(300), sure: true, file: -1 });
    expect(logIssues(r, v, NOW).block).toEqual(["no shift", "no machine", "no quantity", "parts # longer than 60 characters: use ranges or split the row"]);
    expect(logDraftOf(null)).toMatchObject({ date: "", shift: "", qty: null, file: -1 });
    expect(logDraftOf({ ...tx(), anyway: true, moved: true })).toMatchObject({ anyway: true, moved: true });
    const a = attDraftOf({ date: "2026-12-09", shift: "Night", dept: "Welding TX", present: 1e9, absent: -2, vacation: "3", overtime: 1.5, file: 2 });
    expect(a).toMatchObject({ shift: "Night", present: 1e9, absent: -2, vacation: null, overtime: 1.5, file: 2 });
    expect(attIssues(a, v, NOW).block).toEqual(["figures must be whole numbers from 0 to 999"]);
  });

  it("a quantity above any paper's is refused; above what the plan still needs is a warning only (the engine's words)", () => {
    expect(logIssues(tx({ qty: 100_000 }), v, NOW).block).toEqual(["quantity above 99,999"]);
    expect(logIssues(tx({ qty: 99_999 }), v, NOW).block).toEqual([]);
    const cells = logCells(lv({ date: "2026-12-08", qty: 5000 }), "p.jpg");
    const out = ENG.computeAll({ ...inp, log: [...inp.log, cells], rd: serialOf("2026-12-08")!, shift: "Shift: Day + Night" });
    const check = (out.logIJ as Cell[][])[inp.log.length][0];
    expect(overPlanOf(check)).toMatch(/^more than the plan still needs: .*not placed: /);
    expect(overPlanOf("✓")).toBeNull();
  });
});
