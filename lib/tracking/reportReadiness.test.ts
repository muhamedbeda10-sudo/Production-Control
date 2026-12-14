import { describe, expect, it } from "vitest";
import { reportReadiness, type ReadinessInputs } from "./reportReadiness";
import { exportRefusal, readinessOf, DATA_CHANGED } from "@/lib/domain/reportCopy";
import type { DataQuality, DqIssue, SourceHealth } from "./dataQuality";

// The review before a report leaves (#784, ADR 0102), one case per scenario of Beda's brief: Blocked only for a day with
// no production, a failed consistency check or an essential sheet; everything else warns; nothing found = Ready.

const DAY = "2026-12-13";
const quality = (issues: Partial<DqIssue>[] = [], sources: Partial<SourceHealth>[] = []): DataQuality => ({
  asOf: `${DAY}T10:00:00Z`, reconciliation: [],
  issues: issues.map((i, k) => ({ id: `x:${k}`, severity: "review", source: "", line: "", mo: "", model: "", stage: "", qty: null, unit: "", day: DAY, what: "", fix: "", href: "", ...i })),
  sources: sources.map((s) => ({ source: "", health: "Healthy", lastUpdate: null, effectiveDay: DAY, total: null, issues: 0, note: "", ...s })),
});
const base: ReadinessInputs = {
  day: DAY, ranDay: DAY, failedChecks: [], sheetsFailed: [], partial: null,
  papers: { day: DAY, expected: 26, received: 26, missing: [] }, noAttendance: [], quality: quality(), rows: [], noTarget: [], ordersHref: "/dashboard#orders",
};
const of = (x: Partial<ReadinessInputs>) => reportReadiness({ ...base, ...x });

describe("ADR 0102 (#784): the review before export", () => {
  it("a day with both shifts recorded and nothing to correct is Ready; a recorded zero is a day like any other", () => {
    expect(of({})).toEqual({ status: "Ready", items: [] });
    expect(of({ rows: [{ status: "In Progress", reason: "", action: "" }] }).status).toBe("Ready");
  });

  it("a day with no production is Blocked and never reported as another day", () => {
    const r = of({ ranDay: "2026-12-12" });
    expect(r.status).toBe("Blocked");
    expect(r.items[0]).toMatchObject({ level: "blocked", source: "Production papers", href: `/log?day=${DAY}` });
    expect(r.items[0].what).toMatch(/not made for another day/);
  });

  it("a failed consistency check or an essential sheet blocks; an optional sheet or a partial file warns", () => {
    expect(of({ failedChecks: [{ name: "Day chain", what: "x" }] }).status).toBe("Blocked");
    expect(of({ sheetsFailed: [{ name: "Summary", essential: true }] }).status).toBe("Blocked");
    const r = of({ sheetsFailed: [{ name: "KPIs", essential: false }], partial: "The file holds 9 of 12 days" });
    expect(r.status).toBe("Needs review");
    expect(r.items.map((i) => i.what)).toEqual(["The KPIs sheet could not be made: the file goes without it", "The file holds 9 of 12 days"]);
  });

  it("#785: a month file names the other days short of papers or attendance; the report day is not counted twice", () => {
    const r = of({ otherDays: [
      { day: DAY, expected: 26, missing: ["Cutting TR Night"], noAttendance: [] },
      { day: "2026-12-10", expected: 26, missing: [], noAttendance: [] },
      { day: "2026-12-07", expected: 26, missing: ["Punching LV/MB Night", "Bending LV/MB Day"], noAttendance: ["Painting Day"] },
    ] });
    expect(r.status).toBe("Needs review");
    expect(r.items).toEqual([
      expect.objectContaining({ source: "Production papers", count: 2, href: "/shifts?day=2026-12-07", what: expect.stringMatching(/Other days.*7 Dec 2 of 26/) }),
      expect.objectContaining({ source: "Attendance", count: 1, href: "/shifts?day=2026-12-07" }),
    ]);
    expect(of({ otherDays: [{ day: "2026-12-10", expected: 26, missing: [], noAttendance: [] }] }).status).toBe("Ready");
  });

  it("one shift recorded: the missing papers and production with no attendance warn, with the screen that fixes them", () => {
    const r = of({ papers: { day: DAY, expected: 4, received: 2, missing: [{ dept: "Cutting", line: "TR", shift: "Night" }, { dept: "Welding", line: "TR", shift: "Night" }] }, noAttendance: [{ dept: "Painting", shift: "Day" }] });
    expect(r.status).toBe("Needs review");
    expect(r.items).toEqual([
      expect.objectContaining({ source: "Production papers", count: 2, href: `/shifts?day=${DAY}`, what: expect.stringContaining("Cutting Night, Welding Night") }),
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
      ["Delay notes", 1, "/dashboard#orders"], ["Delay notes", 1, "/dashboard#orders"], ["Targets", 1, "/admin/library?table=lineTargets"],
    ]);
  });

  it("blocks come first in the verdict", () => {
    expect(readinessOf([{ level: "review", source: "a", count: 1, what: "", href: null }, { level: "blocked", source: "b", count: 1, what: "", href: null }]).items[0].source).toBe("b");
  });
});

describe("ADR 0102 (#784): an export goes only as the copy reviewed", () => {
  const now = new Date("2026-12-14T10:00:00Z"), dataAt = new Date("2026-12-14T09:00:00Z");
  const copy = { userId: 1, expiresAt: new Date("2026-12-14T10:30:00Z"), dataAt, status: "Needs review" as const, hasFile: true };
  it("goes for its own account, kept, not blocked, on the data it was made from", () => {
    expect(exportRefusal(copy, 1, now, dataAt)).toBeNull();
  });
  it("refuses another account's copy, an expired one, a blocked one, and one whose data changed since the review", () => {
    expect(exportRefusal(copy, 2, now, dataAt)?.status).toBe(404);
    expect(exportRefusal(null, 1, now, dataAt)?.status).toBe(404);
    expect(exportRefusal({ ...copy, expiresAt: now }, 1, now, dataAt)?.status).toBe(410);
    expect(exportRefusal({ ...copy, hasFile: false }, 1, now, dataAt)?.status).toBe(410);
    expect(exportRefusal({ ...copy, status: "Blocked" }, 1, now, dataAt)?.status).toBe(409);
    expect(exportRefusal(copy, 1, now, new Date("2026-12-14T09:45:00Z"))).toEqual({ status: 409, error: DATA_CHANGED, changed: true });
  });
});
