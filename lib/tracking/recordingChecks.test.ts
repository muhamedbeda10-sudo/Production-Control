import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ENG, type Cell, type TrackInputs } from "./engine";
import { voidedCells } from "./inputs";
import { overPlanOf } from "./paperChecks";
import { serialOf } from "@/lib/domain/dates";
import {
  attCells, attDraftOf, attIssues, cleanRead, dayBefore, flagStops, intakeVocab, logCells, logDraftOf, logIssues, paperFlags, shiftDay, shiftStarted,
  typedAttIssue, PAPER_AGAIN, type AttDraft, type LogDraft,
} from "./intake";

// Recording correctness (audit 10-12: LOG-1, LOG-3, LOG-4, LOG-9, AI-5): what Read papers flags, refuses and moves,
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

  it("a paper recorded before flags each of its rows; a flagged row needs its own tick, a hard one never passes", () => {
    const f = paperFlags(EMPTY, [logCells(tx(), "p.jpg"), logCells(lv(), "q.jpg")], [attCells(att(), "p.jpg")], { log: [true, false], att: [true] });
    expect(f.log.map(why)).toEqual([[PAPER_AGAIN], null]);
    expect(f.att[0]).toEqual({ why: [PAPER_AGAIN], hard: false, replaces: false });
    expect(flagStops(f.log[0], false)).toBe(true);
    expect(flagStops(f.log[0], true)).toBe(false);
    expect(flagStops(f.log[1], false)).toBe(false);
    expect(flagStops({ why: ["x"], hard: true, replaces: false }, true)).toBe(true);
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

describe("LOG-3: a department's shift is counted once", () => {
  const lvDept = (r: readonly Cell[]) => /uss|lv|mb|meter|panel/i.test(String(r[2]));
  const day = Math.max(...inp.att.filter((r) => typeof r[0] === "number" && lvDept(r)).map((r) => r[0] as number));
  const row = inp.att.find((r) => r[0] === day && lvDept(r))!;
  const run = (a: Cell[][]) => ENG.computeAll({ ...inp, att: a, rd: day, shift: "Shift: Day + Night" }).dash.raw.att as Record<string, [number, number]>;

  it("the paper's row recorded a second time doubled the line's people (audit: LV 91 -> 116); the review now flags it to replace", () => {
    const before = run(inp.att);
    const again = [...row.slice(0, 9), "read by AI from photo2.jpg"] as Cell[];
    const twice = run([...inp.att, again]);
    expect(twice.LV[0]).toBe(before.LV[0] + Number(row[3]));
    expect(before.LV).toEqual([91, 4]);
    expect(twice.LV).toEqual([116, 7]);
    const f = paperFlags({ log: [], att: inp.att }, [], [again]);
    expect(f.att[0]).toMatchObject({ hard: false, replaces: true });
    expect(f.att[0]!.why[0]).toMatch(/^already recorded: \d+ present \(from a paper\), recording this replaces it$/);
    // replaced: the old row voided (blank in its place), the paper's row added: counted once, with the new figures
    const i = inp.att.indexOf(row);
    const replaced = inp.att.map((r, k) => (k === i ? voidedCells(r) : r));
    expect(run([...replaced, again]).LV).toEqual(before.LV);
    const fewer = [...row.slice(0, 3), Number(row[3]) - 1, ...row.slice(4, 9), "read by AI"] as Cell[];
    expect(run([...replaced, fewer]).LV[0]).toBe(before.LV[0] - 1);
  }, 30_000);

  it("two rows of one department's shift in one review can never both be recorded (TR and LV)", () => {
    const f = paperFlags(EMPTY, [], [attCells(att(), "a"), attCells(att({ present: 9 }), "b"), attCells(att({ dept: String(row[2]), shift: row[1] as "Day" }), "a"), attCells(att({ dept: String(row[2]), shift: row[1] as "Day" }), "b")]);
    expect(f.att.map((x) => x?.hard ?? null)).toEqual([null, true, null, true]);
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

  it("an undated night paper read at 07:30 goes on the night before, marked; a day paper stays on today (TR and LV rows)", () => {
    const got = cleanRead({
      production: [{ date: "", shift: "Night", stage: "Cutting", machine: "Punch 2", fg: "FG-SUSA-8567020", part: "ENCLOSURE", qty: 4 }, { date: "", shift: "Day", stage: "Welding", fg: "TX-12006", part: "Tank", qty: 1 }],
      attendance: [{ date: "2026-12-10", shift: "Night", dept: "Welding TX", present: 5 }],
    }, v, 0, { dayISO: "2026-12-10", shift: "", now: morning });
    expect(got.log.map((r) => [r.date, r.shift, !!r.moved])).toEqual([["2026-12-09", "Night", true], ["2026-12-10", "Day", false]]);
    expect(got.att[0]).toMatchObject({ date: "2026-12-09", moved: true });
    expect(logIssues(got.log[0], v, morning).warn[0]).toMatch(/^taken as 2026-12-09: the next day's Night shift had not begun/);
    expect(logIssues(got.log[0], v, morning).block).toEqual([]);
  });
});

describe("LOG-9: an impossible calendar day is refused, never moved to another day", () => {
  it("serialOf, the read, the review and the typed attendance", () => {
    expect(serialOf("2026-11-31")).toBeNull();
    expect(serialOf("2026-13-45")).toBeNull();
    expect(serialOf("2026-02-30")).toBeNull();
    expect(serialOf("2026-12-09")).toBe(46365);
    expect(serialOf("2028-02-29")).not.toBeNull();
    const got = cleanRead({ production: [{ date: "2026-11-31", shift: "Day", stage: "Cutting", machine: "Punch 2", part: "ENCLOSURE", qty: 1 }] }, v, 0, { dayISO: "2026-12-09", shift: "" });
    expect(got.log[0]).toMatchObject({ date: "", unreadDate: "2026-11-31" }); // REC-1: never the picked day in its place
    expect(logIssues(tx({ date: "2026-13-45" }), v, NOW).block).toEqual(["not a day on the calendar"]);
    expect(attIssues(att({ date: "2026-11-31" }), v, NOW).block).toEqual(["not a day on the calendar"]);
    expect(typedAttIssue({ date: "2026-02-30", shift: "Day", dept: "Welding TX", present: 3, absent: null, overtime: null }, v.depts, NOW)).toBe("no date");
    expect(logCells(tx({ date: "2026-11-31" }), "")[0]).toBe("");
  });
});

describe("REC-1: a read date that is not a day blocks its row, never lands on the picked day", () => {
  const read = (date: unknown) => cleanRead({ production: [{ date, shift: "Day", stage: "Cutting", machine: "Punch 2", part: "ENCLOSURE", qty: 1 }], attendance: [{ date, shift: "Day", dept: "Welding TX", present: 3 }] }, v, 0, { dayISO: "2026-12-09", shift: "", now: NOW });
  it.each(["2026-11-31", "08-12-2026", "12/8/2026", "yesterday"])("%s: no date, the text kept, blocked on both tabs", (raw) => {
    const got = read(raw);
    expect(got.log[0]).toMatchObject({ date: "", unreadDate: raw });
    expect(got.att[0]).toMatchObject({ date: "", unreadDate: raw });
    expect(logIssues(got.log[0], v, NOW).block).toEqual([`date not readable: "${raw}", pick the day`]);
    expect(attIssues(got.att[0], v, NOW).block).toEqual([`date not readable: "${raw}", pick the day`]);
  });
  it("a real day passes (padded when written short); no date at all takes the picked day", () => {
    expect(read("2026-12-08").log[0]).toMatchObject({ date: "2026-12-08" });
    expect(read("2026-12-8").log[0]).toMatchObject({ date: "2026-12-08" });
    expect(read("2026-12-8").log[0].unreadDate).toBeUndefined();
    expect(read("").log[0]).toMatchObject({ date: "2026-12-09" });
    expect(read(undefined).att[0]).toMatchObject({ date: "2026-12-09" });
    expect(logIssues(read("2026-12-8").log[0], v, NOW).block).toEqual([]);
  });
  it("Confirm keeps the unreadable text, so the server blocks it too; a picked day clears it", () => {
    const r = logDraftOf({ ...read("08-12-2026").log[0] });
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
