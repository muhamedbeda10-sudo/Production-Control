import { describe, expect, it } from "vitest";
import { validateInput } from "@/lib/domain/aiInput";
import { sourceOf } from "@/lib/domain/reports/sources";
import { answerOf, Refused, type AskIn } from "./ask";
import { Ledger } from "./ledger";
import { ASSISTANT_MODEL, costOf, MONTH_CEILING, MONTH_MOST, monthState, priced } from "./money";
import { looksLikeCode, Names } from "./names";
import { numberWordIn } from "./numberWords";
import { hrefOfPlace, hrefOfRead, placeSaid, PLACES } from "./places";
import { SYSTEM } from "./prompt";
import { takenApart } from "./reply";
import { ASK_SETS, HIDDEN } from "./sets";
import { TOOLS } from "./tools";
import { workedOut } from "./workOut";

const names = new Names([
  { k: "O", names: ["40999-001", "79999"] }, { k: "S", names: ["19999"] }, { k: "B", names: ["49999E19M19"] },
  { k: "C", names: ["Northwind Cable Company", "Eastern Power Company"] }, { k: "U", names: ["Samir Example"] },
]);
const read = { title: "Orders", days: ["2026-12-26"], also: "", href: "/orders" };

describe("no figure of the model's own (ADR 0142)", () => {
  const ledger = () => { const l = new Ledger(); l.figure(596, "int", "left"); l.name("O", "40999-001"); return l; };

  it("shows an answer whose every figure and name is a symbol it was given, with the real ones in their place", () => {
    const l = ledger();
    expect(l.faults("[[a1]] units of [[O1]] are left.")).toEqual([]);
    expect(l.filled("[[a1]] units of [[O1]] are left.")).toBe("596 units of 40999-001 are left.");
  });

  it.each([
    ["a digit", "596 units are left."], ["an Arabic digit", "فاضل ٥٩٦ وحدة"], ["a number in English words", "Twenty units are left."],
    ["a number in Egyptian words", "فاضل عشرين وحدة"], ["the form for two", "متأخر يومين"], ["a symbol nobody gave", "[[a9]] are left."],
    ["a name nobody gave", "[[O4]] is late."], ["a link", "See [here](/orders)"], ["an address", "See https://example.com"], ["a broken symbol", "[[a1 are left"],
  ])("refuses %s", (_what, said) => expect(ledger().faults(said)).not.toEqual([]));

  it("lets one pass, the numbers of a list, and a text of the app with the digits it holds", () => {
    const l = ledger();
    l.text("Auto Stud 2", "machine");
    expect(l.faults("1. one order waits at Auto Stud 2")).toEqual([]);
    expect(l.faults("Auto Stud 3")).not.toEqual([]);
  });

  it("a text that is only a number is a figure, so that it opens no way round", () => {
    const l = new Ledger();
    expect(l.text("596", "note")).toBe("a1=596");
    expect(l.faults("596")).not.toEqual([]);
  });

  it("a text that names an order goes out with its symbol, and is shown with the real one", () => {
    const l = new Ledger(), real = "40999-001: Mono Box at Painting, 13.8/0.4", out = l.text(names.hidden(real, l, true), "blocker", undefined, real);
    expect(out).toBe("O1: Mono Box at Painting, 13.8/0.4");
    expect(l.faults(`It waits: ${out}.`)).toEqual([]);
    expect(l.filled(`It waits: ${out}.`)).toBe(`It waits: ${real}.`);
    expect(l.faults("O1 waits.")).not.toEqual([]);
    expect(l.text(names.hidden("99321-004", l, true), "note")).toBe("X1");
  });

  it("a text of the app cannot look like a symbol or end its cell", () => expect(new Ledger().text("[[a1]] | x\ny", "note")).toBe("[ [a1]] / x y"));

  it("figures of other records are gone and their symbols never given again; the names stay", () => {
    const l = ledger();
    l.outdated();
    expect(l.faults("[[a1]]")).not.toEqual([]);
    expect(l.faults("[[O1]]")).toEqual([]);
    expect(l.figure(7, "int", "x")).toBe("a2=7");
    const again = new Ledger(JSON.parse(JSON.stringify(l.kept())));
    expect(again.name("O", "40999-001")).toBe("O1");
  });
});

describe("numbers in words", () => {
  it.each(["والعشرين", "بالنص", "لاتنين", "نِصف", "أربعة", "half", "Dozen"])("finds %s", (w) => expect(numberWordIn(`x ${w} y`)).toBe(w));
  it.each(["واحد", "الأول", "one", "first", "عربية", "someone"])("leaves %s", (w) => expect(numberWordIn(`x ${w} y`)).toBeNull());
});

describe("names go out as symbols", () => {
  const out = (s: string) => names.hidden(s, new Ledger());
  it("hides orders, projects, models, customers and people, however they are written", () => {
    expect(out("40999-001 واقف ليه")).toBe("O1 واقف ليه");
    expect(out("هو ال٤٠٩٩٩-٠٠١ اتأخر؟")).not.toMatch(/40999|٤٠٩٩٩/);
    expect(out("orders of northwind")).toBe("orders of C1");
    expect(out("orders of Northwind Cable Company?")).toBe("orders of C1?");
    expect(out("project 19999 and 49999e19m19 for Samir")).toBe("project S1 and B1 for U1");
  });
  it("hides a code it does not know, and leaves days, ratings and quantities", () => {
    expect(out("99321-004")).toBe("X1");
    expect(out("250 units of 500kva on 2026-12-26, 26/12")).toBe("250 units of 500kva on 2026-12-26, 26/12");
    expect(looksLikeCode("300")).toBe(false);
  });
  it("what is typed cannot bring in a symbol", () => expect(out("[[a1]]")).toBe("[ [a1]]"));
});

describe("one question to one set", () => {
  const rows = [
    { mo: "40999-001", line: "TR", status: "Delayed", remaining: 12, due: "2026-12-20", customer: "Northwind Cable Company", reason: "waits for 40999-001 papers" },
    { mo: "79999", line: "MB", status: "On track", remaining: 30, due: "2026-12-30", reason: "" },
  ];
  const ask = (i: Partial<AskIn>, l = new Ledger()) => answerOf({ set: "orders", ...i }, rows, l, names, read);

  it("gives each figure and name as a symbol and never a real name", () => {
    const said = ask({ show: ["mo", "line", "remaining", "due", "reason"], where: [{ column: "status", op: "is", values: ["delayed"] }] });
    expect(said).toMatch(/O1 \| \S+ \| a\d+=12 \| a\d+=2026-12-20/);
    expect(said).not.toMatch(/40999|Northwind/);
  });
  it("a symbol in a condition stands for its name, and a sum is the runner's", () => {
    const l = new Ledger();
    expect(ask({ where: [{ column: "mo", op: "is", values: [l.name("O", "79999")] }], measures: [{ how: "sum", column: "remaining" }] }, l)).toMatch(/=30$/);
    expect(ask({ measures: [{ how: "count" }, { how: "sum", column: "remaining" }] })).toMatch(/=2 \| a\d+=42$/);
    expect(ask({ where: [{ column: "due", op: "less_than", values: ["2026-12-26"] }], measures: [{ how: "count" }] })).toMatch(/=1$/);
  });
  it("refuses a column that is not listed or never adds up, and names the words of a column that nothing fits", () => {
    expect(() => ask({ show: ["customer_phone"] })).toThrow(Refused);
    expect(() => ask({ measures: [{ how: "sum", column: "achievement" }] })).toThrow(Refused);
    expect(ask({ where: [{ column: "status", op: "is", values: ["late"] }] })).toMatch(/one of: Delayed; On track/);
  });
});

describe("the sets and the tools", () => {
  it("every column shown is the source's own, and every name among them is hidden", () => {
    for (const s of ASK_SETS) {
      const has = new Set(sourceOf(s.id)?.columns.map((c) => c.id));
      expect([...s.show, ...s.adds].filter((c) => !has.has(c)), s.id).toEqual([]);
      expect(s.adds.filter((c) => !s.show.includes(c)), s.id).toEqual([]);
    }
    const shown = new Set(ASK_SETS.flatMap((s) => [...s.show] as string[]));
    expect(["mo", "so", "soi", "bom", "fg", "customer"].filter((c) => shown.has(c) && !HIDDEN[c])).toEqual([]);
  });
  it("each tool's input is checked by the shape the model reads", () => {
    const def = TOOLS.find((t) => t.name === "ask_rows")!;
    expect(validateInput(def.input_schema, { set: "orders", where: [{ column: "status", op: "is", values: ["Delayed"] }], limit: 5 }).ok).toBe(true);
    for (const bad of [{}, { set: "users" }, { set: "orders", limit: 400 }, { set: "orders", sql: "x" }]) expect(validateInput(def.input_schema, bad).ok).toBe(false);
  });
  it("the instructions hold no name of the factory's data and no real figure", () => expect(SYSTEM).not.toMatch(/\d{5}/));
});

describe("figures put together", () => {
  const l = new Ledger();
  const a = l.figure(30, "int", "made"), b = l.figure(12, "int", "left"), h = l.figure(4, "hours", "h"), d = l.figure("2026-12-26", "day", "d"), e = l.figure("2026-12-20", "day", "e");
  const s = (x: string) => x.split("=")[0];
  it("adds, subtracts, shares and counts the days between", () => {
    expect(workedOut({ how: "sum", of: [s(a), s(b)], what: "all" }, l)).toMatch(/=42$/);
    expect(workedOut({ how: "difference", of: [s(a), s(b)], what: "x" }, l)).toMatch(/=18$/);
    expect(workedOut({ how: "share", of: [s(b), s(a)], what: "x" }, l)).toMatch(/=0.4$/);
    expect(workedOut({ how: "difference", of: [s(d), s(e)], what: "x" }, l)).toMatch(/=6$/);
  });
  it("refuses units with hours, days with units, and what was never given", () => {
    for (const of of [[s(a), s(h)], [s(a), s(d)], [s(a), "a99"]]) expect(() => workedOut({ how: "sum", of, what: "x" }, l)).toThrow(Refused);
  });
});

describe("the answer's parts, the pages and the money", () => {
  it("takes the next questions and the title off the end", () => {
    expect(takenApart("It waits.\n\nNext: Why? | Who?\nTitle: Late order")).toEqual({ words: "It waits.", next: ["Why?", "Who?"], title: "Late order" });
    expect(takenApart("It waits.")).toEqual({ words: "It waits.", next: [], title: "" });
  });
  it("leads only to the app's own pages", () => {
    expect(hrefOfPlace("order", { order: "40999-001" })).toBe("/trace?mo=40999-001");
    expect(() => hrefOfPlace("today", { order: "1" })).toThrow(Refused);
    expect(() => hrefOfPlace("orders", { line: "XX" })).toThrow(Refused);
    for (const p of Object.values(PLACES)) expect(p.path).toMatch(/^\/[a-z/]+$/);
    for (const s of ASK_SETS) expect(hrefOfRead(s.id, { day: "2026-12-26", line: "TR" })).toMatch(/^\//);
  });
  it("says the page a question is asked on, its order behind a symbol", () => {
    const l = new Ledger(), said = placeSaid("/trace?mo=40999-001&line=TR", l);
    expect(said).toMatch(/O1 is open/);
    expect(said).not.toContain("40999");
    expect(placeSaid("/orders?view=week&line=LV", l)).toMatch(/week_plan.*LV/);
    expect(placeSaid("https://example.com/nothing", l)).toBe("");
  });
  it("costs what the provider's page says, and the limit stands under the provider's own", () => {
    expect(priced(ASSISTANT_MODEL)).toBe(true);
    expect(costOf("claude-sonnet-5-6", { read: 1e6, written: 1e6, kept: 1e6, again: 1e6 })).toBeCloseTo(14.6);
    expect(() => costOf("claude-other", { read: 1, written: 1, kept: 0, again: 0 })).toThrow();
    expect(MONTH_MOST).toBeLessThan(MONTH_CEILING);
    expect([39, 40, 50].map((s) => monthState(s, 50))).toEqual(["open", "near", "reached"]);
    expect(monthState(0, 0)).toBe("reached");
  });
});
