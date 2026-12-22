import { describe, expect, it } from "vitest";
import { readinessOf, reportReadiness, type ReadinessInputs } from "./reportReadiness";
import type { DataQuality, DqIssue, SourceHealth } from "./dataQuality";

// The checks of a report day (#784; on the report's tab since #802, ADR 0107), one case per scenario of Beda's brief:
// Blocked only for a day with no production or a failed consistency check; everything else warns; nothing found = Ready.

const DAY = "2026-12-13";
const quality = (issues: Partial<DqIssue>[] = [], sources: Partial<SourceHealth>[] = []): DataQuality => ({
  asOf: `${DAY}T10:00:00Z`, reconciliation: [], accepted: [],
  issues: issues.map((i, k) => ({ id: `x:${k}`, severity: "review", source: "", line: "", mo: "", model: "", stage: "", qty: null, unit: "", day: DAY, what: "", fix: "", href: "", mark: `x:${k}`, rows: 1, group: `x:${k}`, alike: "", ...i })),
  sources: sources.map((s) => ({ source: "", health: "Healthy", lastUpdate: null, effectiveDay: DAY, total: null, issues: 0, note: "", ...s })),
});
const base: ReadinessInputs = {
  day: DAY, ranDay: DAY, failedChecks: [],
  papers: { day: DAY, expected: 26, received: 26, missing: [] }, noAttendance: [], quality: quality(), rows: [], noTarget: [],
};
const of = (x: Partial<ReadinessInputs>) => reportReadiness({ ...base, ...x });

describe("the checks of a report day (#784, #802)", () => {
  it("a day with both shifts recorded and nothing to correct is Ready; a recorded zero is a day like any other", () => {
    expect(of({})).toEqual({ status: "Ready", items: [] });
    expect(of({ rows: [{ status: "In Progress", reason: "", action: "" }] }).status).toBe("Ready");
  });

  it("a day with no production is Blocked and never reported as another day", () => {
    const r = of({ ranDay: "2026-12-12" });
    expect(r.status).toBe("Blocked");
    expect(r.items[0]).toMatchObject({ level: "blocked", source: "Production papers", href: `/records?day=${DAY}` });
    expect(r.items[0].what).toMatch(/not made for another day/);
  });

  it("a failed consistency check blocks", () => {
    expect(of({ failedChecks: [{ name: "Day chain", what: "x" }] }).status).toBe("Blocked");
  });

  it("one shift recorded: the missing papers and production with no attendance warn, with the screen that fixes them", () => {
    const r = of({ papers: { day: DAY, expected: 4, received: 2, missing: [{ dept: "Cutting", line: "TR", shift: "Night" }, { dept: "Welding", line: "TR", shift: "Night" }] }, noAttendance: [{ dept: "Painting", shift: "Day" }] });
    expect(r.status).toBe("Needs review");
    expect(r.items).toEqual([
      expect.objectContaining({ source: "Production papers", count: 2, href: `/records?day=${DAY}`, what: expect.stringContaining("Cutting Night, Welding Night") }),
      expect.objectContaining({ source: "Attendance", count: 1, what: expect.stringContaining("Painting Day") }),
    ]);
  });

  it("rows of the day placed on no order or looking copied warn; another day's do not (a month change keeps them apart)", () => {
    const r = of({ quality: quality([
      { id: "unallocated:MB", line: "MB", qty: 40 }, { id: "paper-flag:Possible duplicate:3", what: "Possible duplicate: same rows" },
      { id: "unallocated:LV", line: "LV", qty: 5, day: "2026-11-30" },
    ]) });
    expect(r.items.map((i) => [i.source, i.count])).toEqual([["Production papers", 1], ["Allocation", 1]]);
    expect(r.items[1].what).toContain("MB 40 pcs");
  });

  it("a stale MTR, its rows to correct and parts-map gaps warn", () => {
    const r = of({ quality: quality([{ source: "MTR", what: "2 MTR rows with no MTR number" }], [
      { source: "MTR", health: "Stale", note: "Last sync ok; stale after 3 h without a run", lastUpdate: "2026-12-13T05:00:00Z" },
      { source: "Parts maps", issues: 4, href: "/admin/library?table=gaps&gap=maps&line=TR" },
    ]) });
    expect(r.items.map((i) => i.source)).toEqual(["Parts maps", "MTR", "MTR"]);
    expect(r.items[1].what).toMatch(/^MTR stale/);
  });

  it("delayed MOs of every line with no reason, or a reason and no recovery plan, warn apart; a line with no target warns", () => {
    const r = of({
      rows: [{ status: "Delayed", reason: "", action: "" }, { status: "Delayed", reason: "Drawing", action: "" }, { status: "Delayed", reason: "Drawing", action: "Overtime" }, { status: "Completed", reason: "", action: "" }],
      noTarget: ["PSS"],
    });
    expect(r.items.map((i) => [i.source, i.count, i.href])).toEqual([
      ["Delay notes", 1, "/orders/delays"], ["Delay notes", 1, "/orders/delays"], ["Targets", 1, "/admin/library?table=targets"],
    ]);
  });

  it("blocks come first in the verdict", () => {
    expect(readinessOf([{ level: "review", source: "a", count: 1, what: "", href: null }, { level: "blocked", source: "b", count: 1, what: "", href: null }]).items[0].source).toBe("b");
  });
});
