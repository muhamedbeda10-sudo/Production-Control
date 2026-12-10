import { describe, it, expect } from "vitest";
import { currentPlanNo, findPlanForDate, type PlanWindow } from "./findPlan";
import { serialToUtcMs } from "./dates";

const excelSerialToDate = (serial: number) => new Date(serialToUtcMs(serial));

const plans: PlanWindow[] = [
  { planNo: 26, startDate: excelSerialToDate(46200) },
  { planNo: 27, startDate: excelSerialToDate(46207) },
];

describe("findPlanForDate", () => {
  it("cut (lead 2): day 46205 is covered by plan 27 (start 46207 - 2 = 46205)", () => {
    expect(findPlanForDate(plans, excelSerialToDate(46205), 2)).toBe(27);
  });

  it("welding (lead 1): day 46205 is NOT yet covered by plan 27, falls to 26", () => {
    // 46207 - 1 = 46206 > 46205, so plan 27's window hasn't opened; plan 26 (start 46200) covers it
    expect(findPlanForDate(plans, excelSerialToDate(46205), 1)).toBe(26);
  });

  it("picks the latest-starting plan whose window has opened", () => {
    expect(findPlanForDate(plans, excelSerialToDate(46211), 1)).toBe(27);
  });

  it("returns null when no plan covers the day", () => {
    expect(findPlanForDate(plans, excelSerialToDate(46100), 2)).toBeNull();
  });
});

describe("currentPlanNo", () => {
  it("is the plan of the week the day falls in — the latest that has begun", () => {
    expect(currentPlanNo(plans, excelSerialToDate(46200))).toBe(26);
    expect(currentPlanNo(plans, excelSerialToDate(46206))).toBe(26); // next week's plan is in, its week is not
    expect(currentPlanNo(plans, excelSerialToDate(46207))).toBe(27);
    expect(currentPlanNo(plans, excelSerialToDate(46300))).toBe(27);
  });

  it("is the plan that begins soonest while none has begun, and never the setup bucket", () => {
    expect(currentPlanNo(plans, excelSerialToDate(46100))).toBe(26);
    expect(currentPlanNo([{ planNo: 0, startDate: excelSerialToDate(46000) }], excelSerialToDate(46100))).toBeNull();
    expect(currentPlanNo([], excelSerialToDate(46100))).toBeNull();
  });
});
