import { describe, expect, it } from "vitest";
import { readInputsFile } from "./numberLock";
import { ENG, LOG_COLS } from "./engine";
import { isoOf } from "@/lib/domain/dates";
import { dataQualityOf, dqLogRow, mtrRowQuality, type DqInputs } from "./dataQuality";
import type { MtrEntry } from "./mtrView";

const base = (x: Partial<DqInputs> = {}): DqInputs => ({
  now: "2026-12-14T06:00:00.000Z", today: "2026-12-14", paperDay: "2026-12-13", lastWorkingDay: "2026-12-13",
  papers: { day: "2026-12-13", expected: 4, received: 4, missing: [] }, gaps: { expected: [], below: [], noAttendance: [], supplied: [], belowRows: [] },
  logChecks: [], log: [], checks: [{ name: "Done adds up", ok: true, what: "x" }],
  mtr: { lastRun: { at: "2026-12-14T05:30:00.000Z", result: "ok", message: null }, readAt: null, lastDay: "2026-12-13", rows: 10, textQty: 0, noMtrNo: 0, textDate: 0, identicalGroups: 0 },
  parts: { TR: { boms: 3, issues: [] } }, orders: [], paperFlags: [], ...x,
});
const mtr = (p: Partial<MtrEntry>): MtrEntry => ({ id: 1, day: "2026-12-13", dateText: "", soi: "S", msn: "M", product: "P", code: "C", mtrNo: "1", qty: 5, status: "Done", mo: "", gone: false, voided: null, ...p });

describe("dataQualityOf", () => {
  it("all clean: every source healthy, no issues", () => {
    const d = dataQualityOf(base());
    expect(d.issues).toEqual([]);
    expect(d.sources.filter((s) => s.health !== "Not applicable" && s.health !== "Healthy").map((s) => s.source)).toEqual([]);
  });
  it("a row the engine cannot count is critical, with its day's Log link; a missing paper needs review", () => {
    const d = dataQualityOf(base({
      log: [{ day: "2026-12-13", qty: 10, mo: "PF01/MO/1", stage: "Cutting", part: "Tank" }],
      logChecks: [{ check: "no such MO", line: "TX", placed: "", placements: [], byUnits: false }],
      papers: { day: "2026-12-13", expected: 4, received: 3, missing: [{ dept: "Welding", line: "TR", shift: "Night" }] },
    }));
    expect(d.issues.map((i) => [i.severity, i.source])).toEqual([["critical", "Production papers"], ["review", "Production papers"]]);
    expect(d.issues[0]).toMatchObject({ mo: "PF01/MO/1", qty: 10, href: "/log?day=2026-12-13" });
    expect(d.sources.find((s) => s.source === "Production papers")!.health).toBe("Critical");
  });
  it("an MTR sync older than 3 hours is stale; a failed one is critical", () => {
    expect(dataQualityOf(base({ mtr: { ...base().mtr, lastRun: { at: "2026-12-14T01:00:00.000Z", result: "ok", message: null } } })).sources.find((s) => s.source === "MTR")!.health).toBe("Stale");
    const f = dataQualityOf(base({ mtr: { ...base().mtr, lastRun: { at: "2026-12-14T05:30:00.000Z", result: "error", message: "403" } } }));
    expect(f.sources.find((s) => s.source === "MTR")!.health).toBe("Critical");
  });
  it("parts-map findings are counted on the Parts maps source and listed only on the Gaps tab (#714)", () => {
    const d = dataQualityOf(base({ parts: { TR: { boms: 3, issues: [] }, LV: { boms: 2, issues: [
      { map: "B1", kind: "noMap", what: "B1 has no parts map", fix: "seed it" }, { map: "USS", kind: "lineInvalid", what: "bad line", fix: "fix it" },
    ] } } }));
    expect(d.issues.filter((i) => i.source === "Parts maps")).toEqual([]);
    expect(d.sources.find((s) => s.source === "Parts maps")).toMatchObject({ health: "Critical", issues: 2, total: 5, href: "/admin/library?table=gaps&gap=maps&line=LV" });
  });
  it("a failed consistency check is a critical reconciliation issue", () => {
    const d = dataQualityOf(base({ checks: [{ name: "Done adds up", ok: false, what: "3 vs 4" }] }));
    expect(d.issues[0]).toMatchObject({ severity: "critical", source: "Reconciliation" });
  });
  it("the orders' own checks and the paper flags are issues of the one feed (#716)", () => {
    const d = dataQualityOf(base({
      orders: [{ line: "LV", mo: "PF01/MO/9", bom: "USS-1", open: false, qty: 10, complete: 7, due: "2026-12-10", issues: ["Closed below plan"] },
        { line: "MB", mo: "", bom: "DMB-2", open: true, qty: 5, complete: 0, due: null, issues: ["No stage detail"] }],
      paperFlags: [{ reason: "Possible duplicate", line: "TR", row: 4, day: "2026-12-13", mo: "PF01/MO/1", bom: "B", pieces: 6, detail: "Cutting · same as Log row 3" }],
    }));
    expect(d.issues.map((i) => [i.severity, i.source, i.line])).toEqual([["review", "Orders", "LV"], ["review", "Production papers", "TR"], ["info", "Orders", "MB"]]);
    expect(d.issues[0]).toMatchObject({ what: "Closed below plan: Closed with 7 of 10 made", href: expect.stringContaining("closed=1") });
    expect(d.issues[1]).toMatchObject({ href: "/log?day=2026-12-13", fix: "Void the copy on the Log" });
    expect(d.sources.find((s) => s.source === "Orders")).toMatchObject({ health: "Requires review", issues: 2, total: 2 });
  });
  it("papers older than the last working day are stale", () => {
    expect(dataQualityOf(base({ paperDay: "2026-12-11" })).sources[0].health).toBe("Stale");
  });
});

describe("mtrRowQuality", () => {
  it("counts text quantities, missing MTR numbers, text dates and identical groups; gone rows left out", () => {
    const q = mtrRowQuality([mtr({ id: 1 }), mtr({ id: 2 }), mtr({ id: 3, qty: null }), mtr({ id: 4, mtrNo: "" }), mtr({ id: 5, day: "", dateText: "4+7" }), mtr({ id: 6, gone: true, qty: null })]);
    expect(q).toMatchObject({ rows: 5, textQty: 1, noMtrNo: 1, textDate: 1, identicalGroups: 1, lastDay: "2026-12-13" });
  });
});

describe("on the recorded inputs", () => {
  it("reads every Log row and the engine's checks without a failure", () => {
    const inp = readInputsFile("tests/fixtures/tracking/inputs-2026-12-09.json.gz");
    const out = ENG.computeAll({ ...inp, rd: ENG.logDays(inp)[0], shift: "" });
    const d = dataQualityOf(base({ gaps: out.result.papers, logChecks: out.result.logChecks, checks: out.result.checks, log: inp.log.map((c) => dqLogRow(c, LOG_COLS, isoOf)) }));
    expect(d.reconciliation.length).toBe(out.result.checks.length);
    expect(new Set(d.issues.map((i) => i.id)).size).toBe(d.issues.length);
  });
});
