import { describe, it, expect } from "vitest";
import { WORKER_SECTIONS, isWorkerSection, normalizeEmpId, sectionDept } from "./workerSections";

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

});
