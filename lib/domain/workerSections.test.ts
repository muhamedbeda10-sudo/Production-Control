import { describe, it, expect } from "vitest";
import { OPEN_SECTIONS, WORKER_SECTIONS, isRetiredSection, isWorkerSection, normalizeEmpId, sectionDept, sectionLabel } from "./workerSections";

describe("normalizeEmpId", () => {
  it("survives how a badge number gets typed on the floor", () => {
    expect(normalizeEmpId("100058")).toBe("100058");
    expect(normalizeEmpId("  100058 ")).toBe("100058");
    expect(normalizeEmpId("100 058")).toBe("100058"); // read off the badge in two halves
    expect(normalizeEmpId("\t100058\n")).toBe("100058");
  });

  it("upper-cases so a lettered ID matches either way", () => {
    expect(normalizeEmpId("w-12a")).toBe("W-12A");
  });

  it("treats a blank box as no answer, not as a worker", () => {
    expect(normalizeEmpId("")).toBe("");
    expect(normalizeEmpId("   ")).toBe("");
  });
});

describe("worker sections", () => {

  it("registers the leak testers under their department's own code", () => {
    expect(sectionDept("LeakTest")).toBe("LeakTest");
  });

  it("has no quality-control section", () => {
    expect(isWorkerSection("Quality")).toBe(false);
    expect(WORKER_SECTIONS.map((s) => s.label as string)).not.toContain("Quality Control");
  });

  it("retires the panels' welding: kept for its records' names, offered to nobody new", () => {
    expect(isRetiredSection("WeldingLV")).toBe(true);
    for (const s of WORKER_SECTIONS) expect(isRetiredSection(s.code), s.code).toBe(s.code === "WeldingLV");
    expect(isRetiredSection("WeldingTX")).toBe(false);
    expect(isRetiredSection("nonsense")).toBe(false);
    // still a section, with its name, for the people once in it
    expect(isWorkerSection("WeldingLV")).toBe(true);
    expect(sectionLabel("WeldingLV")).toBe("Welding USS/LV");
    expect(OPEN_SECTIONS.map((s) => s.code as string)).not.toContain("WeldingLV");
    expect(OPEN_SECTIONS).toHaveLength(WORKER_SECTIONS.length - 1);
  });
});
