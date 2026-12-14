import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ENG, type TrackInputs } from "./engine";
import { dashView } from "./dashboard";
import { NO_REASON, daysLateOf, delayReasonCounts, filterReportRows, managementReport, managementSheets, reportRows, topExceptions, type MgmtRow } from "./managementReport";
import { delayNoteCells, delayNoteSubject } from "./delayNotes";
import { serialOf } from "@/lib/domain/dates";
import { delayNoteSchema } from "@/lib/schemas/managementReport";
import { workbookBytes } from "@/lib/excel/workbook";

// The Management report (spec #511) read off the engine's run of a recorded day: its rows are the engine's open MOs, its
// figures the engine's by name, and a delay note is an MO Follow-up row the engine reads back.

const inp = JSON.parse(gunzipSync(readFileSync(new URL("../../tests/fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url))).toString("utf8")) as TrackInputs;
const RD = 46364; // Tue 08-12, the audit's report day
const run = (extra: Partial<TrackInputs> = {}) => ENG.computeAll({ ...inp, ...extra, rd: RD, shift: "Shift: Day + Night" });
const out = run();
const rep = managementReport(out);
const byLine = Object.fromEntries(rep.lines.map((l) => [l.summary.line, l]));

describe("ADR 0101: the Management report reads the engine", () => {
  it("has the three lines, each with the engine's open MOs of the day, delayed first", () => {
    expect(rep.lines.map((l) => l.summary.line)).toEqual(["TR", "LV", "MB"]);
    const open = out.result.orders.filter((o) => o.showOpen);
    expect(rep.lines.reduce((n, l) => n + l.rows.length, 0)).toBe(open.length);
    for (const l of rep.lines) {
      const ranks = l.rows.map((r) => ["Delayed", "In Progress", "Completed"].indexOf(r.status));
      expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
      expect(l.rows.every((r) => r.line === l.summary.line)).toBe(true);
    }
  });
  it("its headline is the Dashboard's line figures", () => {
    const v = dashView(out, null);
    expect(byLine.TR.summary).toMatchObject({ planned: 1359, done: 796, remaining: 563, delayed: 34, mos: 136, completed: 64, inProgress: 38 });
    expect(byLine.TR.summary.suppliedOnDay).toBe(v.day.supplied);
    expect(byLine.LV.summary.suppliedOnDay).toBeNull();
    expect(byLine.MB.summary.suppliedOnDay).toBeNull();
    expect(byLine.TR.rows.filter((r) => r.status === "Delayed")).toHaveLength(34);
  });
  it("each row carries the engine's figures of its MO; LV / MB have no supply", () => {
    const o = out.result.orders.find((x) => x.moKey === byLine.TR.rows[0].moKey)!;
    expect(byLine.TR.rows[0]).toMatchObject({ planned: o.plannedQty, done: o.done, remaining: o.remaining, dayShift: o.finishedDayShift, nightShift: o.finishedNightShift, status: o.status });
    expect(byLine.TR.rows.every((r) => typeof r.suppliedToDate === "number")).toBe(true);
    for (const l of [byLine.LV, byLine.MB]) expect(l.rows.every((r) => r.suppliedOnDay === null && r.suppliedToDate === null)).toBe(true);
    const delayed = byLine.TR.rows.find((r) => r.status === "Delayed")!;
    expect(delayed.expectedTyped).toBe(false); // nothing typed: the engine's computed date
    expect(byLine.TR.rows.filter((r) => r.status !== "Delayed").every((r) => r.expected === null)).toBe(true);
  });
  it("reads a delay note back from the MO Follow-up rows: the newest up to the day, '-' as nothing typed", () => {
    const d = byLine.TR.rows.find((r) => r.status === "Delayed")!;
    const day = "2026-12-08";
    const typed = delayNoteCells({ day: "2026-12-07", moKey: d.moKey, reason: "Material", action: "Steel arrives Wed", expected: "2026-12-20" });
    const later = delayNoteCells({ day, moKey: d.moKey, reason: "Manpower", action: "", expected: null });
    const afterDay = delayNoteCells({ day: "2026-12-09", moKey: d.moKey, reason: "Quality", action: "x", expected: "2026-12-30" });
    const one = managementReport(run({ mof: [typed] })).lines[0].rows.find((r) => r.moKey === d.moKey)!;
    expect(one).toMatchObject({ reason: "Material", action: "Steel arrives Wed", expected: "2026-12-20", expectedTyped: true });
    const two = managementReport(run({ mof: [typed, later, afterDay] })).lines[0].rows.find((r) => r.moKey === d.moKey)!;
    expect(two).toMatchObject({ reason: "Manpower", action: "", expectedTyped: false, expected: d.expected });
  });
  it("makes the Excel sheets: Summary, then one per line with its rows", () => {
    const sheets = managementSheets(rep, "2026-12-08", "8 Dec 10:00");
    expect(sheets.map((s) => s.name)).toEqual(["Summary", "Transformers", "LV Panels", "Meter Boxes"]);
    expect(sheets[0].rows.map((r) => r.Planned)).toEqual(rep.lines.map((l) => l.summary.planned));
    expect(sheets[1].rows).toHaveLength(byLine.TR.rows.length);
    const row = sheets[1].rows[0] as Record<string, unknown>, r: MgmtRow = byLine.TR.rows[0];
    expect(row).toMatchObject({ Status: r.status, MO: r.mo, Planned: r.planned, "Done to date": r.done, Remaining: r.remaining });
    if (byLine.MB.rows.length) expect(sheets[3].rows[0]["Supplied on the day"]).toBe("—");
    const empty = managementSheets({ lines: rep.lines.map((l) => ({ ...l, rows: [] })) }, "2026-12-08", "now");
    expect(empty[1].rows).toEqual([expect.objectContaining({ Status: "No open MO on this day", MO: null })]);
  });
  it("the sheets make a workbook in the house style (the style fits every sheet, empty ones too)", async () => {
    for (const r of [rep, { lines: rep.lines.map((l) => ({ ...l, rows: [] })) }]) {
      const made = await workbookBytes(managementSheets(r, "2026-12-08", "now"));
      expect(made.ok && made.names).toEqual(["Summary", "Transformers", "LV Panels", "Meter Boxes"]);
    }
  });
});

describe("ADR 0101: a delay note is an MO Follow-up row", () => {
  it("is the MO Follow-up row: day, MO key, reason, action, expected; blanks written as '-'", () => {
    expect(delayNoteCells({ day: "2026-12-08", moKey: "A | B ", reason: "Drawing", action: " fix ", expected: "2026-12-10" }))
      .toEqual([serialOf("2026-12-08"), "A | B ", "Drawing", "fix", serialOf("2026-12-10"), ""]); // the key as the engine has it
    expect(delayNoteCells({ day: "2026-12-08", moKey: "A | B", reason: "Drawing", action: "  ", expected: null }).slice(3, 5)).toEqual(["-", "-"]);
    expect(delayNoteSubject(delayNoteCells({ day: "2026-12-08", moKey: "A | B", reason: "Drawing", action: "", expected: null }))).toBe("Delay note · A | B · 2026-12-08");
  });
  it("refuses an expected date before the report day, or a day that is no date", () => {
    const n = { day: "2026-12-08", moKey: "A", reason: "Material", action: "" };
    expect(delayNoteSchema.safeParse({ ...n, expected: "2026-12-07" }).error?.issues[0].message).toMatch(/before the report day/);
    expect(delayNoteSchema.safeParse({ ...n, expected: "2026-12-08" }).success).toBe(true);
    expect(delayNoteSchema.safeParse({ ...n, expected: "2026-02-30" }).success).toBe(false);
  });
  it("its schema takes the fixed reasons only and up to 140 characters of recovery plan", () => {
    const ok = { day: "2026-12-08", moKey: "A | B", reason: "Quality", action: "redo", expected: "" };
    expect(delayNoteSchema.parse(ok)).toMatchObject({ expected: null });
    expect(delayNoteSchema.safeParse({ ...ok, reason: "Weather" }).success).toBe(false);
    expect(delayNoteSchema.safeParse({ ...ok, reason: "Machine capacity" }).success).toBe(true); // the sheet's most used reason
    expect(delayNoteSchema.safeParse({ ...ok, action: "x".repeat(141) }).success).toBe(false);
    expect(delayNoteSchema.safeParse({ ...ok, day: "8-12" }).success).toBe(false);
  });
});

describe("top exceptions (brief phase 5)", () => {
  const row = (key: string, status: string, due: string | null, remaining: number, planned = 10) =>
    ({ key, status, due, remaining, planned, mo: key, line: "TR" }) as unknown as MgmtRow;
  it("delayed MOs only, longest past due first, then the larger share left, five at most", () => {
    const rows = [row("a", "Delayed", "2026-12-10", 2), row("b", "Delayed", "2026-12-01", 1), row("c", "In Progress", "2026-11-01", 9),
      row("d", "Delayed", "2026-12-10", 8), ...["e", "f", "g"].map((k) => row(k, "Delayed", "2026-12-12", 1))];
    const top = topExceptions(rows, "2026-12-14");
    expect(top.map((t) => t.row.key)).toEqual(["b", "d", "a", "e", "f"]);
    expect(top[0].daysLate).toBe(13);
  });
});

describe("#782: the Dashboard's one orders table", () => {
  const row = (key: string, line: string, status: string, reason = "", extra: Partial<MgmtRow> = {}) =>
    ({ key, line, status, reason, mo: `MO-${key}`, soi: `SOI-${key}`, so: "", product: `Model ${key}`, fg: `FG-${key}`, ...extra }) as unknown as MgmtRow;
  const rows = [row("a", "TR", "Delayed", "Material"), row("b", "LV", "Delayed"), row("c", "MB", "Delayed", "machine capacity"),
    row("d", "TR", "In Progress"), row("e", "MB", "Delayed", "Material"), row("f", "LV", "Delayed", "-x-")];

  it("puts every line's rows in one list, delayed first", () => {
    const all = reportRows(rep);
    expect(all).toHaveLength(rep.lines.reduce((n, l) => n + l.rows.length, 0));
    const ranks = all.map((r) => ["Delayed", "In Progress", "Completed"].indexOf(r.status));
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
  });
  it("counts the delayed MOs by reason, the list's spelling, 'No reason recorded' its own bar, most first", () => {
    expect(delayReasonCounts(rows)).toEqual([
      { reason: "Material", count: 2 }, { reason: "-x-", count: 1 }, { reason: "Machine capacity", count: 1 }, { reason: NO_REASON, count: 1 },
    ]);
    expect(delayReasonCounts([])).toEqual([]);
  });
  it("filters by line, status, reason and a search of the MO, SOI or model", () => {
    const keys = (f: Parameters<typeof filterReportRows>[1]) => filterReportRows(rows, f).map((r) => r.key);
    expect(keys({})).toEqual(["a", "b", "c", "d", "e", "f"]);
    expect(keys({ line: "MB" })).toEqual(["c", "e"]);
    expect(keys({ status: "In Progress" })).toEqual(["d"]);
    expect(keys({ reason: NO_REASON })).toEqual(["b"]);
    expect(keys({ reason: "Machine capacity" })).toEqual(["c"]);
    expect(keys({ reason: "Material", line: "TR" })).toEqual(["a"]);
    expect(keys({ q: "soi-e" })).toEqual(["e"]);
    expect(keys({ q: " model d " })).toEqual(["d"]);
  });
  it("days late = calendar days past due on the report day", () => {
    expect(daysLateOf({ due: "2026-12-10" }, "2026-12-14")).toBe(4);
    expect(daysLateOf({ due: null }, "2026-12-14")).toBeNull();
  });
});
