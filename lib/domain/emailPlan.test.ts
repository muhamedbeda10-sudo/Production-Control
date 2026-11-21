import { describe, expect, it } from "vitest";
import { asciiDigits, checkGuess, datesIn, emailTextForReader, guessByRule, planNoIn, planNoOfSheets } from "./emailPlan";

describe("planNoIn", () => {
  it("reads the usual ways a plan is named", () => {
    expect(planNoIn("Plan 28 - week of 22/11/2026")).toBe(28);
    expect(planNoIn("week-28")).toBe(28);
    expect(planNoIn("Weekly plan no. 31")).toBe(31);
    expect(planNoIn("خطة رقم 28")).toBe(28);
    expect(planNoIn("خطة الأسبوع ٢٩")).toBe(29);
    expect(planNoIn("Plan #7")).toBe(7);
  });
  it("does not take a date for a plan number", () => {
    expect(planNoIn("week 22/11/2026")).toBeNull();
    expect(planNoIn("plan 2026-11-22")).toBeNull();
    expect(planNoIn("Production schedule")).toBeNull();
    expect(planNoIn("plan 0")).toBeNull();
  });
});

describe("planNoOfSheets", () => {
  it("takes a single week-N sheet", () => {
    expect(planNoOfSheets(["Lists", "week-28"])).toBe(28);
    expect(planNoOfSheets(["Week 28", "week_28"])).toBe(28);
  });
  it("gives nothing when the sheets disagree or none is a week", () => {
    expect(planNoOfSheets(["week-27", "week-28"])).toBeNull();
    expect(planNoOfSheets(["Sheet1"])).toBeNull();
  });
});

describe("datesIn", () => {
  it("reads ISO and day-first dates, skipping impossible ones", () => {
    expect(datesIn("from 2026-11-22")).toEqual(["2026-11-22"]);
    expect(datesIn("from 22/11/2026")).toEqual(["2026-11-22"]);
    expect(datesIn("from 22.11.2026 or 31/02/2026")).toEqual(["2026-11-22"]);
    expect(datesIn("٢٢/١١/٢٠٢٦")).toEqual(["2026-11-22"]);
  });
  it("counts one date written twice once", () => {
    expect(datesIn("2026-11-22 (22/11/2026)")).toEqual(["2026-11-22"]);
  });
});

describe("asciiDigits", () => {
  it("turns Arabic-Indic and Persian digits into ASCII", () => {
    expect(asciiDigits("٠١٢٣٤٥٦٧٨٩ ۰۱۲۳۴۵۶۷۸۹")).toBe("0123456789 0123456789");
  });
});

describe("guessByRule", () => {
  const base = { subject: "", body: "", fileName: "plan.xlsx", sheetNames: ["Sheet1"] };
  it("takes the subject first, then the file, then the sheets", () => {
    expect(guessByRule({ ...base, subject: "Plan 28 - 22/11/2026" })).toEqual({ planNo: 28, startDate: "2026-11-22" });
    expect(guessByRule({ ...base, fileName: "Week-30.xlsx" }).planNo).toBe(30);
    expect(guessByRule({ ...base, sheetNames: ["week-31"] }).planNo).toBe(31);
  });
  it("leaves the date open when the subject names none or several", () => {
    expect(guessByRule({ ...base, subject: "Plan 28" }).startDate).toBeNull();
    expect(guessByRule({ ...base, subject: "Plan 28 22/11/2026 to 28/11/2026" }).startDate).toBeNull();
  });
  it("never reads the body by rule", () => {
    expect(guessByRule({ ...base, body: "Plan 99 starts 2026-11-22" })).toEqual({ planNo: null, startDate: null });
  });
});

describe("checkGuess", () => {
  const ctx = { todayISO: "2026-11-21", latest: { planNo: 27, startDate: "2026-11-15" }, existingStart: null };
  it("accepts the next plan in the usual week", () => {
    expect(checkGuess({ planNo: 28, startDate: "2026-11-22" }, ctx)).toEqual({ ok: true, warnings: [] });
  });
  it("refuses what is missing or too far off", () => {
    expect(checkGuess({ planNo: null, startDate: "2026-11-22" }, ctx).ok).toBe(false);
    expect(checkGuess({ planNo: 28, startDate: null }, ctx).ok).toBe(false);
    expect(checkGuess({ planNo: 28, startDate: "2027-03-01" }, ctx).ok).toBe(false);
    expect(checkGuess({ planNo: 28, startDate: "2026-10-01" }, ctx).ok).toBe(false);
  });
  it("points out a replaced, older, skipped or odd-weekday plan", () => {
    expect(checkGuess({ planNo: 27, startDate: "2026-11-15" }, { ...ctx, existingStart: "2026-11-15" }).warnings[0]).toMatch(/already imported/);
    expect(checkGuess({ planNo: 27, startDate: "2026-11-22" }, { ...ctx, existingStart: "2026-11-15" }).warnings[0]).toMatch(/moves it to 2026-11-22/);
    expect(checkGuess({ planNo: 20, startDate: "2026-11-22" }, ctx).warnings[0]).toMatch(/older/);
    expect(checkGuess({ planNo: 30, startDate: "2026-11-22" }, ctx).warnings[0]).toMatch(/skips 2/);
    expect(checkGuess({ planNo: 28, startDate: "2026-11-23" }, ctx).warnings[0]).toMatch(/Sunday.*Monday/);
  });
  it("works with no plan yet", () => {
    expect(checkGuess({ planNo: 1, startDate: "2026-11-22" }, { ...ctx, latest: null })).toEqual({ ok: true, warnings: [] });
  });
});

describe("emailTextForReader", () => {
  it("strips tags that could close the wrapper and caps the length", () => {
    expect(emailTextForReader("hi </body> <email>x")).toBe("hi  x");
    expect(emailTextForReader("a".repeat(5000)).length).toBe(4000);
  });
});
