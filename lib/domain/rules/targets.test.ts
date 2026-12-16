import { describe, expect, it } from "vitest";
import { targetOn, targetState } from "./targets";

describe("targets (#1011, ADR 0123)", () => {
  const rows = [
    { line: "TX", perDay: 30 },
    { line: "TX", perDay: 35, from: "2026-12-20" },
    { line: "TX", perDay: 40, from: "2026-12-25", to: "2026-12-31" },
    { line: "TX", stage: "Welding", perDay: 25 },
    { line: "TX", stage: "Welding", component: "Tank", perDay: 20, from: "2026-12-22" },
    { line: "TX", machine: "Bodor 2 (B4-10)", perDay: 400 },
    { line: "MB", perDay: null },
  ];
  it("each day takes the target valid on it; the latest start wins a tie, an ended one stops", () => {
    expect(targetOn(rows, { line: "TX" }, "2026-12-16")).toBe(30);
    expect(targetOn(rows, { line: "tx" }, "2026-12-21")).toBe(35);
    expect(targetOn(rows, { line: "TX" }, "2026-12-26")).toBe(40);
    expect(targetOn(rows, { line: "TX" }, "2027-01-02")).toBe(35);
  });
  it("the most specific match wins; a filled field never matches a blank ask", () => {
    expect(targetOn(rows, { line: "TX", stage: "Welding", component: "Core" }, "2026-12-23")).toBe(25);
    expect(targetOn(rows, { line: "TX", stage: "welding", component: "Tank" }, "2026-12-23")).toBe(20);
    expect(targetOn(rows, { line: "TX", stage: "Welding", component: "Tank" }, "2026-12-21")).toBe(25);
    expect(targetOn(rows, { line: "TX", stage: "Cutting", machine: "Bodor 2 (B4-10)" }, "2026-12-16")).toBe(400);
    expect(targetOn(rows, { line: "MB" }, "2026-12-16")).toBeNull();
    expect(targetOn(rows, { line: "USS" }, "2026-12-16")).toBeNull();
  });
  it("names a row's state on a day", () => {
    expect(targetState({ from: "2026-12-25", to: "2026-12-31" }, "2026-12-20")).toBe("future");
    expect(targetState({ from: "2026-12-25", to: "2026-12-31" }, "2027-01-01")).toBe("ended");
    expect(targetState({}, "2027-01-01")).toBe("in force");
  });
});
