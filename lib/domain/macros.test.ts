import { describe, expect, it } from "vitest";
import { addressOf, allReady, checkMacro, fileOf, listOf, macrosIn, pageSays, readyMacros, stepOf, stepSays, withMacro, withoutMacro, type Macro, type PageStep } from "./macros";

// Friday 2026-12-25 has no papers: the day before Saturday is Thursday.
const D = { newest: "2026-12-26", days: ["2026-12-26", "2026-12-24", "2026-12-23", "2026-12-22", "2026-12-21", "2026-12-20", "2026-12-19", "2026-12-17"] };
const NEXT = { newest: "2026-12-27", days: ["2026-12-27", ...D.days] };
const step = (to: string, more: Partial<PageStep> = {}): PageStep => ({ do: "open", label: "A page", to, ...more });
const macro = (id: string, name: string, steps: Macro["steps"] = [step("/today")]): Macro => ({ id, name, steps });

describe("a page as a step", () => {
  it("keeps the view, the line and the filters, and opens on the newest day of the day it is run", () => {
    const s = stepOf("/orders?view=order&line=TR&only=late&day=2026-12-26", D)!;
    expect(s).toEqual({ do: "open", label: "All orders, transformers, late", to: "/orders?view=order&line=TR&only=late" });
    expect(addressOf(s, NEXT)).toBe("/orders?view=order&line=TR&only=late");
  });
  it("moves a day of the last few with the recorded days, over a day off, and drops what is that day's alone", () => {
    const s = stepOf("/records?view=rows&day=2026-12-24&row=9&paper=4", D)!;
    expect(s.when).toEqual({ back: 1 });
    expect(s.to).toBe("/records?view=rows");
    expect(addressOf(s, D)).toBe("/records?view=rows&day=2026-12-24");
    expect(addressOf(s, NEXT)).toBe("/records?view=rows&day=2026-12-26");
  });
  it("keeps an older day, or one with no papers, as that very day with its row", () => {
    expect(stepOf("/records?view=rows&day=2026-12-17&row=9", D)).toMatchObject({ to: "/records?view=rows&day=2026-12-17&row=9" });
    expect(stepOf("/records?day=2026-12-25", D)).toEqual({ do: "open", label: "Records", to: "/records?day=2026-12-25" });
  });
  it("moves a period: the month so far, the last days, one day; an older period stays", () => {
    expect(stepOf("/reports/production?from=2026-12-01&to=2026-12-26", D)!.when).toEqual({ month: true });
    // a month that is over is asked for on another day of the next one
    expect(stepOf("/reports/production?from=2026-11-01&to=2026-11-30", { newest: "2026-12-05", days: ["2026-12-05"] })).not.toHaveProperty("when");
    // seven days picked on the seventh are seven days; a period up to today, past the newest papers, moves too
    expect(stepOf("/reports/machines?from=2026-12-01&to=2026-12-07", { newest: "2026-12-07", days: ["2026-12-07"] })!.when).toEqual({ from: 6, to: 0 });
    expect(stepOf("/reports/machines?from=2026-12-14&to=2026-12-27", D)!.when).toEqual({ from: 13, to: 0 });
    const week = stepOf("/reports/machines?from=2026-12-20&to=2026-12-26", D)!;
    expect(week.when).toEqual({ from: 6, to: 0 });
    expect(addressOf(week, NEXT)).toBe("/reports/machines?from=2026-12-21&to=2026-12-27");
    expect(addressOf(stepOf("/reports/production?from=2026-12-24&to=2026-12-24", D)!, D)).toBe("/reports/production?day=2026-12-24");
    expect(stepOf("/reports/production?from=2026-11-01&to=2026-11-30", D)).toMatchObject({ to: "/reports/production?from=2026-11-01&to=2026-11-30" });
  });
  it("takes a file only where a report makes one", () => {
    expect(fileOf("/reports/production?line=MB")).toBe("/api/reports/run/production?line=MB");
    expect(fileOf("/reports/checks")).toBeNull();
    expect(stepOf("/orders", D, true)).not.toHaveProperty("file");
    expect(stepSays(stepOf("/reports/production?line=MB", D, true)!)).toBe("Production report, meter boxes, with its Excel file");
  });
  it("is no page outside the app", () => {
    for (const to of ["https://a.b/today", "//a.b/today", "/\\a.b", "/api/v1/me", "/login", "today", "/reports/../api"]) expect(stepOf(to, D), to).toBeNull();
  });
  it("names an order by its number", () => expect(pageSays("/trace?mo=1-001&line=MB")).toBe("1-001, meter boxes"));
  it("says a month and a week that stay as they are", () => {
    expect(pageSays("/plans?view=week&plan=51")).toBe("The week's plan, week 51");
    expect(pageSays("/orders?view=order&line=TR&month=Nov+2026")).toBe("All orders, transformers, Nov 2026");
  });
});

describe("the one check", () => {
  it("passes every ready macro, each with a page's own three that fit the ring", () => {
    for (const m of allReady()) expect(checkMacro(m), m.name).toEqual({ ok: true, value: m });
    for (const p of ["/today", "/orders", "/plans", "/records", "/reports/production", "/trace", "/admin/users"]) expect(readyMacros(p), p).toHaveLength(3);
  });
  it("refuses with a sentence what is not a macro", () => {
    const bad = (m: unknown) => { const c = checkMacro(m); return c.ok ? "" : c.error; };
    expect(bad(null)).toMatch(/mark/);
    expect(bad(macro("a", "  "))).toBe("Give the macro a name.");
    expect(bad(macro("a", "x".repeat(21)))).toMatch(/20 letters/);
    expect(bad(macro("a", "A", []))).toMatch(/one step/);
    expect(bad(macro("a", "A", Array(9).fill(step("/today"))))).toMatch(/up to 8/);
    expect(bad(macro("a", "A", [step("https://a.b")]))).toBe("Step 1 opens no page of the app.");
    expect(bad(macro("a", "A", [step("/orders", { file: true })]))).toMatch(/only a report/);
    expect(bad(macro("a", "A", [step("/orders", { when: { back: -1 } })]))).toMatch(/days/);
  });
  it("keeps a step of a kind it does not know as it is", () => {
    const m = macro("a", "A", [step("/today"), { do: "ask", label: "What is late", words: "what is late" }]);
    expect(checkMacro(m)).toEqual({ ok: true, value: m });
  });
});

describe("the kept list", () => {
  const strange = { id: "z", later: true }, list = [macro("a", "One"), strange, macro("b", "Two")];
  it("reads what it knows and keeps the rest", () => {
    expect(macrosIn(list).map((m) => m.id)).toEqual(["a", "b"]);
    expect(withMacro(list, macro("b", "Three"))).toEqual({ ok: true, value: [list[0], strange, macro("b", "Three")] });
    expect(withoutMacro(list, "a")).toEqual([strange, list[2]]);
    expect(listOf("not json")).toEqual([]);
  });
  it("refuses a name that stands already, and one too many", () => {
    expect(withMacro(list, macro("c", "one"))).toMatchObject({ ok: false, error: expect.stringContaining("One") });
    expect(withMacro(Array.from({ length: 12 }, (_, i) => macro(`m${i}`, `M${i}`)), macro("n", "New"))).toMatchObject({ ok: false });
  });
});
