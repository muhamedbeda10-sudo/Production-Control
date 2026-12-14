import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

// The assistant's read of the production report (Beda 09-12 card: the chat reads the new report): the tracking engine's
// own numbers for a recorded day — the sheet's Tue 08-12-2026 (the figures lib/tracking/tracking.test.ts pins and the
// 09-12 answer to Beda: 16 machines, Day 11,650 / Night 10,288 pcs, 29 delayed MOs) — through the screens' cached run,
// stubbed here.

const h = vi.hoisted(() => ({ report: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/tracking", () => ({ reportFor: h.report }));
vi.mock("@/lib/server/errors", () => ({ userMessage: (e: Error, what: string) => `Could not ${what}: ${e.message}` }));

import type { User } from "@prisma/client";
import { ENG, type TrackInputs } from "@/lib/tracking/engine";
import { serialOf } from "@/lib/domain/dates";
import type { ToolCtx } from "@/lib/server/ai/tools/types";
import { getProductionReport } from "@/lib/server/ai/tools/productionReport";
import { shownRows } from "@/lib/tracking/aiReport";

const inp = (): TrackInputs => JSON.parse(gunzipSync(readFileSync(new URL("./fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url))).toString("utf8"));
const OUT = ENG.computeAll(inp());
const RD = serialOf("2026-12-08")!;
const ctx: ToolCtx = { user: { id: 1, name: "Sara", isAdmin: false, isOwner: false } as User, hidden: new Set(), now: new Date("2026-12-09T08:00:00Z"), todayISO: "2026-12-09" };
const run = async (i: Parameters<typeof getProductionReport.run>[0]) => JSON.parse((await getProductionReport.run(i, ctx)).text);
// a list over the tools' cut (result.ts) comes as { rows, more }
const rows = (x: unknown): string[][] => (Array.isArray(x) ? x : rows((x as { rows: unknown }).rows)) as string[][];

beforeEach(() => {
  vi.clearAllMocks();
  h.report.mockResolvedValue({ out: OUT, rd: RD, shift: { id: "full" }, days: [RD, RD - 1], inp: null, importedAt: new Date() });
});

describe("get_production_report", () => {
  it("gives the dashboard by default: each line's plan to date and the report day, as the engine computed them", async () => {
    const r = await run({});
    expect(h.report).toHaveBeenCalledWith(null, null);
    expect(Object.keys(r).sort()).toEqual(["dashboard", "day", "recordedDays", "shift"]);
    expect(r).toMatchObject({ day: "2026-12-08", shift: "full", recordedDays: ["2026-12-08", "2026-12-07"] });
    expect(r.dashboard.lines.map((l: { line: string; plannedUnits: number }) => [l.line, l.plannedUnits])).toEqual([
      ["Transformers", 1359], ["LV panels (USS / PSS)", 254], ["Meter boxes", 12000],
    ]);
    // the TX tile: 796 done, 563 remaining (as the sheet, ADR 0081), 34 delayed MOs (ADR 0049; the sheet read 29), 69 % (D221: every stage counted; the sheet read 67 %)
    expect(r.dashboard.lines[0]).toMatchObject({ doneUnits: 796, remainingUnits: 563, achievement: "69%", delayedMos: 34 });
    expect(r.dashboard.reportDay).toMatchObject({ machinesWorked: 16, logEntries: 246, stages: { Cutting: { pieces: 7699, day: 5140, night: 2559 } } });
  });

  it("gives the delayed MOs, machines and departments as their screens' rows", async () => {
    const r = await run({ parts: ["delayed", "machines", "departments"] });
    expect(r.delayed.count).toBe(34);
    expect(r.delayed.rows.more).toBeGreaterThan(0);                    // a long list says how many rows were cut
    expect(rows(r.delayed)[1][1]).toBe("PF01/MO/35975");              // the MO cell's link is its text (the most late, ADR 0049)
    expect(r.machines.title).toContain("Day 11650 pcs");
    expect(rows(r.departments)[2]).toEqual(expect.arrayContaining(["Cutting / Bending", "21 units + 54 pcs"]));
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
    expect(rows(r.departments)[2]).toEqual(expect.arrayContaining(["Cutting / Bending", "21 units + 54 pcs"]));
    expect(rows(r.departments).every((row) => row.length <= 13)).toBe(true);
  });

  it("opens only to whom sees the Dashboard (audit SCR-3)", () => {
    expect(getProductionReport.access).toBe("report.read");
  });

  it("keeps a line's figures, Delayed MOs and machine rows to whom sees that line's Plan Tracker (audit SCR-3)", async () => {
    const as = async (hidden: string[]) => JSON.parse((await getProductionReport.run({ parts: ["dashboard", "delayed", "machines", "departments"] }, { ...ctx, hidden: new Set(hidden) })).text);
    const lineCells = (x: unknown, col: number) => new Set(rows(x).filter((r) => /^[pqdb]$/i.test(r[0])).map((r) => r[col]));

    // the meter boxes are a line of their own (ADR 0026): the panels' screen off leaves them
    expect((await as(["tracker.lv"])).dashboard.lines.map((l: { line: string }) => l.line)).toEqual(["Transformers", "Meter boxes"]);
    const tr = await as(["tracker.lv", "tracker.mb"]);
    expect(tr.dashboard.lines.map((l: { line: string }) => l.line)).toEqual(["Transformers"]);
    expect(tr.delayed.count).toBe(34);                                  // every delayed MO of the fixture is a transformer's
    expect(lineCells(tr.delayed, 3)).toEqual(new Set(["TX"]));
    expect(lineCells(tr.machines, 2)).toEqual(new Set(["TX", ""]));     // a row with no line (no FG) stays for either line
    expect(tr.machines.title).toBe("6 machines / stations worked   ·   Day 2735 pcs   ·   Night 846 pcs");
    expect(tr.dashboard).not.toHaveProperty("reportDay");             // the day's pieces and machines are every line's
    const trDepts = JSON.stringify(tr.departments);
    expect(trDepts).toContain("TRANSFORMERS");
    expect(trDepts).toContain("ATTENDANCE  ·  TR");
    for (const other of ["LV PANELS", "METER BOXES", "LV / MB"]) expect(trDepts).not.toContain(other);

    const lv = await as(["tracker"]);
    expect(lv.dashboard.lines.map((l: { line: string }) => l.line)).toEqual(["LV panels (USS / PSS)", "Meter boxes"]);
    expect(lv.delayed).toMatchObject({ count: 0, title: "0 delayed MOs" });
    expect(rows(lv.delayed)).toContainEqual(["N", "No delayed MOs"]);
    expect(JSON.stringify(lv.delayed)).not.toContain("TRANSFORMERS");   // the TX supplied with no painting record
    const below = rows(lv.delayed).findIndex((r) => r[0] === "S" && r[1] === "RECORDED BELOW A LATER STAGE");
    expect(below).toBeGreaterThan(0);                                   // its all-lines totals left the title
    const lvDepts = JSON.stringify(lv.departments);
    expect(lvDepts).toContain("METER BOXES");
    expect(lvDepts).not.toContain("TRANSFORMERS");
    expect(lineCells(lv.machines, 2)).toEqual(new Set(["MB", "USS", ""])); // the meter boxes show under LV until #252
    // each stage's and machine's totals are what is left on the lines seen
    for (const r of rows(lv.machines).filter((r) => r[0] === "Z" || r[0] === "M")) expect(Number(r.at(-1)!.replace(/,/g, ""))).toBe(Number((r.at(-3) || "0").replace(/,/g, "")) + Number((r.at(-2) || "0").replace(/,/g, "")));
    const day = rows(lv.machines).filter((r) => r[0] === "Z").reduce((t, r) => t + Number(r[7].replace(/,/g, "") || 0), 0);
    expect(lv.machines.title).toContain(`Day ${day} pcs`);

    // both lines seen: the screens' own rows, as before
    const all = await as([]);
    expect(all.dashboard.lines).toHaveLength(3);
    expect(all.machines.title).toContain("16 machines");
    expect(all.dashboard.reportDay.machinesWorked).toBe(16);
  });

  it("reads the day and shift asked", async () => {
    await run({ date: "2026-12-08", shift: "night" });
    expect(h.report).toHaveBeenCalledWith("2026-12-08", "night");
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
