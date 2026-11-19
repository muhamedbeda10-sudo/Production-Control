import { describe, expect, it } from "vitest";
import { REPORT_PERIODS, cleanReportHead, readReportSpec, reportKindOf } from "./aiReports";
import { REPORT_IDEAS, REPORT_IDEA_GROUPS, reportIdeaByKey, reportIdeasFor } from "./reportIdeas";

// Ready-made reports: each a whole saved report that can be kept as it is,
// offered only to someone its screens are opened to and who does not keep it.

describe("the ready-made reports", () => {
  it("are each a report that saves as it stands", () => {
    expect(new Set(REPORT_IDEAS.map((i) => i.key)).size).toBe(REPORT_IDEAS.length);
    expect(new Set(REPORT_IDEAS.map((i) => i.name.toLowerCase())).size).toBe(REPORT_IDEAS.length);
    for (const i of REPORT_IDEAS) {
      expect(i.key).toMatch(/^[a-z][a-z-]+$/);
      expect(REPORT_IDEA_GROUPS).toContain(i.group);
      expect(i.tabs.length).toBeGreaterThan(0);
      expect(cleanReportHead({ name: i.name, about: i.about, instruction: i.spec.instruction, fileName: i.spec.fileName, layout: i.spec.layout })).not.toHaveProperty("error");
      // read back as it is kept: nothing dropped
      expect(readReportSpec(JSON.parse(JSON.stringify(i.spec)))).toEqual(i.spec);
      expect(["file", "written"]).toContain(reportKindOf(i.spec));
      if (i.spec.period) expect(REPORT_PERIODS).toContain(i.spec.period);
      // every tab of a file is named, and named once
      const tabs = i.spec.sheets.map((s) => s.tab);
      expect(tabs.every(Boolean)).toBe(true);
      expect(new Set(tabs).size).toBe(tabs.length);
    }
  });

  it("are found by their key", () => {
    expect(reportIdeaByKey("plan-status-pack")?.name).toBe("Plan status pack");
    expect(reportIdeaByKey("nope")).toBeNull();
    expect(reportIdeaByKey(3)).toBeNull();
  });

  it("are offered to someone their screens are opened to, less the ones already kept", () => {
    const all = reportIdeasFor({ hidden: new Set(), savedNames: [] });
    expect(all.map((i) => i.key)).toEqual(REPORT_IDEAS.map((i) => i.key));
    expect(all.find((i) => i.key === "daily-production-pack")).toEqual({
      key: "daily-production-pack", name: "Daily production pack", about: expect.stringContaining("Excel"), group: "Production", kind: "file", period: "yesterday",
      sheets: ["Departments", "Output by item", "Log TR", "Log LV", "Machine stops", "Attendance"],
    });
    expect(all.find((i) => i.key === "daily-production-report")).toMatchObject({ kind: "written", sheets: [] });
    expect(all.find((i) => i.key === "plan-status-pack")).toMatchObject({ period: null });

    // a screen closed to the person takes every report that reads it
    const noShifts = reportIdeasFor({ hidden: new Set(["shifts"]), savedNames: [] });
    expect(noShifts.some((i) => i.group === "Production")).toBe(false);
    expect(noShifts.map((i) => i.key)).toContain("monthly-consumables-review");
    expect(noShifts.map((i) => i.key)).toContain("weekly-closeout-close-out");
    // the Close-out log closed takes its close-out report with it
    expect(reportIdeasFor({ hidden: new Set(["closeout"]), savedNames: [] }).map((i) => i.key)).not.toContain("weekly-closeout-close-out");
    // the pack reads the Daily log too
    expect(reportIdeasFor({ hidden: new Set(["handover"]), savedNames: [] }).map((i) => i.key)).not.toContain("daily-production-pack");

    // the Plan Tracker is a screen per line: the pack of both needs both
    expect(reportIdeasFor({ hidden: new Set(["tracker.lv"]), savedNames: [] }).map((i) => i.key)).not.toContain("plan-status-pack");
    expect(reportIdeasFor({ hidden: new Set(["tracker"]), savedNames: [] }).map((i) => i.key)).not.toContain("plan-status-pack");

    // kept already, whatever the case and spacing of its name
    expect(reportIdeasFor({ hidden: new Set(), savedNames: ["monthly  CONSUMABLES review"] }).map((i) => i.key)).not.toContain("monthly-consumables-review");
    expect(reportIdeasFor({ hidden: new Set(), savedNames: ["weekly close-out"] }).map((i) => i.key)).not.toContain("weekly-closeout-close-out");
  });
});
