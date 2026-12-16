import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

// The assistant's read of the production report (Beda 09-12 card: the chat reads the new report): the tracking engine's
// own numbers for a recorded day — the sheet's Tue 08-12-2026 (the figures lib/tracking/tracking.test.ts pins and the
// 09-12 answer to Beda: 16 machines, Day 11,650 / Night 10,288 pcs, 29 delayed MOs) — the plan to date through the
// screens' cached whole-day run, the shift's figures through its facts (#1104), both stubbed here.

const h = vi.hoisted(() => ({ report: vi.fn(), facts: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/tracking", () => ({ reportFor: h.report }));
vi.mock("@/lib/server/facts", () => ({ shiftFacts: h.facts }));
vi.mock("@/lib/server/errors", () => ({ userMessage: (e: Error, what: string) => `Could not ${what}: ${e.message}` }));

import type { User } from "@prisma/client";
import { ENG, type TrackInputs } from "@/lib/tracking/engine";
import { serialOf } from "@/lib/domain/dates";
import type { ToolCtx } from "@/lib/server/ai/tools/types";
import { getProductionReport } from "@/lib/server/ai/tools/productionReport";
import { shownRows } from "@/lib/tracking/aiReport";
import { shiftFactsOf, type FactShiftWord } from "@/lib/tracking/facts";

const inp = (): TrackInputs => JSON.parse(gunzipSync(readFileSync(new URL("./fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url))).toString("utf8"));
const OUT = ENG.computeAll(inp());
const SHIFT_RUN = { "": OUT, Day: ENG.computeAll({ ...inp(), shift: "Shift: Day" }), Night: ENG.computeAll({ ...inp(), shift: "Shift: Night" }) };
const RD = serialOf("2026-12-08")!;
const ctx: ToolCtx = { user: { id: 1, name: "Sara", isAdmin: false, isOwner: false } as User, hidden: new Set(), now: new Date("2026-12-09T08:00:00Z"), todayISO: "2026-12-09" };
const run = async (i: Parameters<typeof getProductionReport.run>[0]) => JSON.parse((await getProductionReport.run(i, ctx)).text);
// a list over the tools' cut (result.ts) comes as { rows, more }
const rows = (x: unknown): string[][] => (Array.isArray(x) ? x : rows((x as { rows: unknown }).rows)) as string[][];
const list = <T,>(x: unknown): T[] => (Array.isArray(x) ? x : list((x as { rows: unknown }).rows)) as T[];
const depts = (r: { departments: { rows: unknown } }) => list<{ line: string; dept: string; component: string; made: unknown }>(r.departments.rows);

beforeEach(() => {
  vi.clearAllMocks();
  h.report.mockResolvedValue({ out: OUT, rd: RD, shift: { id: "full" }, days: [RD, RD - 1], inp: null, importedAt: new Date() });
  h.facts.mockImplementation(async (_day: string, shift: FactShiftWord) => shiftFactsOf(SHIFT_RUN[shift], shift));
});

describe("get_production_report", () => {
  it("gives the dashboard by default: each line's plan to date and the report day, as the engine computed them", async () => {
    const r = await run({});
    expect(h.report).toHaveBeenCalledWith(null, "full");
    expect(h.facts).toHaveBeenCalledWith("2026-12-08", "");
    expect(Object.keys(r).sort()).toEqual(["dashboard", "day", "recordedDays", "shift"]);
    expect(r).toMatchObject({ day: "2026-12-08", shift: "full", recordedDays: ["2026-12-08", "2026-12-07"] });
    expect(r.dashboard.lines.map((l: { line: string; plannedUnits: number }) => [l.line, l.plannedUnits])).toEqual([
      ["Transformers", 1359], ["LV panels (USS / PSS)", 254], ["Meter boxes", 12000],
    ]);
    // the TX tile: 796 done, 563 remaining (as the sheet, ADR 0081), 34 delayed MOs (ADR 0049; the sheet read 29), 69 % (D221: every stage counted; the sheet read 67 %)
    expect(r.dashboard.lines[0]).toMatchObject({ doneUnits: 796, remainingUnits: 563, achievement: "69%", delayedMos: 34 });
    expect(r.dashboard.reportDay).toMatchObject({ machinesWorked: 16, logEntries: 246, stages: { Cutting: { pieces: 7699, day: 5140, night: 2559 } } });
  });

  it("gives the delayed MOs as their screen's rows, the machines and departments as named rows of the shift's facts", async () => {
    const r = await run({ parts: ["delayed", "machines", "departments"] });
    expect(r.delayed.count).toBe(34);
    expect(r.delayed.rows.more).toBeGreaterThan(0);                    // a long list says how many rows were cut
    expect(rows(r.delayed)[1][1]).toBe("PF01/MO/35975");              // the MO cell's link is its text (the most late, ADR 0049)
    expect(r.machines.title).toBe("16 machines / stations worked   ·   Day 11650 pcs   ·   Night 10288 pcs");
    expect(r.machines.rows.rows[0]).toEqual({ stage: "Cutting", machine: "Blanking", line: "MB", fgBom: "FG-LV-B-DMB-000002", mo: "", component: "BODY", parts: "whole", day: 32, night: 0, total: 32 });
    expect(depts(r)).toContainEqual(expect.objectContaining({ line: "TR", dept: "Cutting / Bending", component: "Core Frame", made: "21 units + 54 pcs", units: 21, pieces: 54 }));
  });

  it("leaves the attendance out for someone whose Shifts screen is hidden: the departments' output stays", async () => {
    const seen = await run({ parts: ["dashboard", "departments"] });
    expect(seen.dashboard.reportDay.workersPresent).toBeDefined();
    expect(JSON.stringify(seen.departments)).toContain("Laser Cutting");
    const hiddenCtx = { ...ctx, hidden: new Set(["shifts"]) };
    const r = JSON.parse((await getProductionReport.run({ parts: ["dashboard", "departments"] }, hiddenCtx)).text);
    expect(r.dashboard.reportDay).not.toHaveProperty("workersPresent");
    expect(r.dashboard.reportDay.machinesWorked).toBe(16);
    const text = JSON.stringify(r.departments);
    for (const att of ["ATTENDANCE", "Laser Cutting", "Present", "Forklift"]) expect(text).not.toContain(att);
    expect(r.departments).not.toHaveProperty("attendance");
    expect(depts(r)).toContainEqual(expect.objectContaining({ dept: "Cutting / Bending", component: "Core Frame", made: "21 units + 54 pcs" }));
  });

  it("opens only to whom sees the Dashboard (audit SCR-3)", () => {
    expect(getProductionReport.access).toBe("report.read");
  });

  it("keeps a line's figures, Delayed MOs and machine rows to whom sees that line's Plan Tracker (audit SCR-3)", async () => {
    const as = async (hidden: string[]) => JSON.parse((await getProductionReport.run({ parts: ["dashboard", "delayed", "machines", "departments"] }, { ...ctx, hidden: new Set(hidden) })).text);
    const lineCells = (x: unknown, col: number) => new Set(rows(x).filter((r) => /^[pqdb]$/i.test(r[0])).map((r) => r[col]));
    const machineLines = (x: { machines: { rows: unknown } }) => new Set(list<{ line: string }>(x.machines.rows).map((m) => m.line));

    // the meter boxes are a line of their own (ADR 0026): the panels' screen off leaves them
    expect((await as(["tracker.lv"])).dashboard.lines.map((l: { line: string }) => l.line)).toEqual(["Transformers", "Meter boxes"]);
    const tr = await as(["tracker.lv", "tracker.mb"]);
    expect(tr.dashboard.lines.map((l: { line: string }) => l.line)).toEqual(["Transformers"]);
    expect(tr.delayed.count).toBe(34);                                  // every delayed MO of the fixture is a transformer's
    expect(lineCells(tr.delayed, 3)).toEqual(new Set(["TX"]));
    expect(machineLines(tr)).toEqual(new Set(["TX", ""]));             // a row with no line (no FG) stays for either line
    expect(tr.machines.title).toBe("6 machines / stations worked   ·   Day 2735 pcs   ·   Night 846 pcs");
    expect(tr.dashboard).not.toHaveProperty("reportDay");             // the day's pieces and machines are every line's
    expect(new Set(depts(tr).map((d) => d.line))).toEqual(new Set(["TR"]));
    expect(new Set(tr.departments.attendance.map((a: { area: string }) => a.area))).toEqual(new Set(["TR"]));

    const lv = await as(["tracker"]);
    expect(lv.dashboard.lines.map((l: { line: string }) => l.line)).toEqual(["LV panels (USS / PSS)", "Meter boxes"]);
    expect(lv.delayed).toMatchObject({ count: 0, title: "0 delayed MOs" });
    expect(rows(lv.delayed)).toContainEqual(["N", "No delayed MOs"]);
    expect(JSON.stringify(lv.delayed)).not.toContain("TRANSFORMERS");   // the TX supplied with no painting record
    const below = rows(lv.delayed).findIndex((r) => r[0] === "S" && r[1] === "RECORDED BELOW A LATER STAGE");
    expect(below).toBeGreaterThan(0);                                   // its all-lines totals left the title
    expect(new Set(depts(lv).map((d) => d.line))).toEqual(new Set(["LV", "MB"]));
    expect(new Set(lv.departments.attendance.map((a: { area: string }) => a.area))).toEqual(new Set(["LV"]));
    expect(machineLines(lv)).toEqual(new Set(["MB", "USS", ""]));
    // the title's pieces are what is left on the lines seen
    const day = list<{ day: number }>(lv.machines.rows).reduce((t, m) => t + m.day, 0);
    expect(lv.machines.title).toContain(`Day ${day} pcs`);

    // both lines seen: the screens' own rows, as before
    const all = await as([]);
    expect(all.dashboard.lines).toHaveLength(3);
    expect(all.machines.title).toContain("16 machines");
    expect(all.dashboard.reportDay.machinesWorked).toBe(16);
  });

  it("reads the day asked from the whole day's run and the shift asked from its facts", async () => {
    const r = await run({ date: "2026-12-08", shift: "night", parts: ["dashboard", "machines"] });
    expect(h.report).toHaveBeenCalledWith("2026-12-08", "full");
    expect(h.facts).toHaveBeenCalledWith("2026-12-08", "Night");
    expect(r.shift).toBe("night");
    expect(r.dashboard.title).toContain("Night shift");
    expect(r.dashboard.lines[0]).toMatchObject({ doneUnits: 796 });   // the plan to date is the whole day's
    expect(r.machines.title).toBe("6 machines / stations worked   ·   Night 10288 pcs");
  });

  it("says when the day asked is not recorded (the newest recorded day comes back)", async () => {
    expect((await run({ date: "2026-12-01" })).note).toContain("2026-12-01 is not a recorded day");
    expect((await run({ date: "2026-12-08" })).note).toBeUndefined();
  });

  it("says so when nothing is recorded yet, and a failure in words", async () => {
    h.report.mockResolvedValue(null);
    expect((await getProductionReport.run({}, ctx)).text).toBe("No production is recorded in the app yet.");
    h.report.mockRejectedValue(new Error("engine down"));
    expect(await getProductionReport.run({}, ctx)).toEqual({ ok: false, text: "Could not read the production report: engine down" });
  });
});

describe("the report's cells", () => {
  it("as the screen shows them: a link is its text, trailing blanks and blank rows go", () => {
    expect(shownRows([["D", '=HYPERLINK("#gid=900119&range=B4:L76", "21 units + 54 pcs")', "", ""], ["", ""], ["S", 1500]])).toEqual([["D", "21 units + 54 pcs"], ["S", "1,500"]]);
  });
});
