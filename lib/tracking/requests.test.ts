import { describe, expect, it } from "vitest";
import { draftReply, emailDay, itemsSummary, orderNamed, requestItems, requestOrdersOf, type RequestOrder } from "./requests";
import { isDueBy, isOverdue, refKindOf, refsOf, requestsDueMarkdown } from "@/lib/domain/requests";

const order = (o: Partial<RequestOrder>): RequestOrder => ({
  line: "LV", sub: "PSS", key: "k", moKey: "", so: "", soi: "", mo: "", product: "", fg: "", status: "In Progress", planned: 10,
  dayShift: 0, nightShift: 0, madeOnDay: 0, done: 4, suppliedOnDay: null, suppliedToDate: null, remaining: 6, achievement: 0.4, shortage: 0.6,
  due: "2026-12-20", expected: null, expectedTyped: false, reason: "", action: "", projected: "2026-12-19", atRisk: false, bom: "", parts: [], ...o,
});

const A = order({ key: "a", mo: "SF01/MO/20099-003", soi: "S01372-8", fg: "FG-LIB-PSC-AQ-AF-001", status: "Delayed", reason: "Material shortage", action: "Expedite enclosure", expected: "2026-12-22", due: "2026-12-10" });
const B = order({ key: "b", mo: "SF01/MO/20099-002", soi: "S01372-8", fg: "FG-LIB-PSC-AQ-AF-001" });
const C = order({ key: "c", mo: "PF01/MO/45406-001", soi: "S01433-10", fg: "FG-44001", line: "TR", status: "Completed", done: 10, remaining: 0 });

describe("#998 a request's numbers", () => {
  it("names an MO by itself or by its own number, an SOI, an SO and an FG", () => {
    expect(orderNamed(A, "sf01/mo/20099-003")).toBe(true);
    expect(orderNamed(A, "20099-003")).toBe(true);
    expect(orderNamed(A, "0099-003")).toBe(false);
    expect(orderNamed(A, "S01372-8")).toBe(true);
    expect(orderNamed(A, "FG-LIB-PSC-AQ-AF-001")).toBe(true);
    expect(orderNamed(A, "")).toBe(false);
  });
  it("matches each number once to every order it names; a number on no plan stays, with none", () => {
    const items = requestItems(["S01372-8", "s01372-8 ", "S09999-1", "SF01/MO/20099-002"], [A, B, C]);
    expect(items.map((i) => [i.ref, i.kind, i.orders.map((o) => o.key)])).toEqual([
      ["S01372-8", "soi", ["a", "b"]], ["S09999-1", "soi", []], ["SF01/MO/20099-002", "mo", ["b"]],
    ]);
    expect(itemsSummary(items)).toBe("2 MOs: 1 delayed, 1 in progress · 1 not on the plans");
  });
  it("kinds of numbers", () => {
    expect([refKindOf("SF01/MO/20101-001"), refKindOf("S01433-10"), refKindOf("FG-PSC-AL-AA-001"), refKindOf("TX-44003"), refKindOf("SLP")]).toEqual(["mo", "soi", "fg", "fg", "other"]);
    expect(refsOf([" a ", "A", "", "b"])).toEqual(["A", "B"]);
  });
  it("the draft reply is short: open and late orders one line each, the done and the missing numbers one line each (Beda 16-12)", () => {
    const text = draftReply({ fromName: "Hatem Aldawi", subject: "LV plan", answer: "We added a night shift.", items: requestItems(["S01372-8", "S01433-10", "X1", "SF01/MO/20999"], [A, B, C]) }, "2026-12-16");
    expect(text.split("\n")).toEqual([
      "Dear Hatem,", "",
      "Status as of 16-Dec-2026:",
      "S01372-8:",
      "  - 20099-003 (LV): 6 left, late (due 10-Dec), expected 22-Dec. Material shortage.",
      "  - 20099-002 (LV): 6 left, expected 19-Dec.",
      "- Completed: S01433-10 (1 MO).",
      "- Not on our plans: X1, 20999.",
      "", "We added a night shift.", "", "Best regards,",
    ]);
    expect(emailDay(null)).toBe("—");
    // an order its SOI and its MO both name is said once (#1023)
    const twice = draftReply({ fromName: "Hatem", subject: "x", answer: "", items: requestItems(["S01372-8", "SF01/MO/20099-002"], [A, B]) }, null);
    expect(twice.split("20099-002").length - 1).toBe(1);
    // a number with done and open orders says how many are done, one open order on its line
    const mixed = draftReply({ fromName: "Hatem", subject: "x", answer: "", items: requestItems(["S01433-10"], [C, order({ key: "d", mo: "PF01/MO/45406-003", soi: "S01433-10", line: "TR" })]) }, null);
    expect(mixed).toContain("- S01433-10 (1 of 2 MOs done): 45406-003: 6 left, expected 19-Dec.");
  });
  it("a long list keeps REPLY_MO_LINES open MOs and counts the rest", () => {
    const many = Array.from({ length: 15 }, (_, n) => order({ key: `m${n}`, mo: `PF01/MO/1000${n}`, fg: "TX-14002", line: "TR" }));
    const text = draftReply({ fromName: "Hatem", subject: "x", answer: "", items: requestItems(["TX-14002"], many) }, null);
    expect(text).toContain("- 3 more open MOs: in the app.");
    expect(text.split("\n").filter((l) => l.startsWith("  - ")).length).toBe(12);
  });
  it("a BoM number names its MOs and the reply says per component what is still short (#1037)", () => {
    expect(refKindOf("44003E19M14")).toBe("bom");
    const parts = [{ key: "k1", bom: "44003E19M14", components: [
      { component: "Core frame", stages: [{ stage: "Cutting", plan: 10, done: 6, left: 4, parts: [] }, { stage: "Welding", plan: 10, done: 4, left: 6, parts: [] }] },
      { component: "Tank", stages: [{ stage: "Cutting", plan: 10, done: 10, left: 0, parts: [] }] },
    ] }] as unknown as Parameters<typeof requestOrdersOf>[1];
    const [o] = requestOrdersOf([order({ key: "TR|k1", mo: "PF01/MO/1", line: "TR", status: "Delayed", reason: "Material shortage", expected: "2026-12-24" })], parts);
    expect(o.bom).toBe("44003E19M14");
    expect(o.parts).toEqual([{ component: "Core frame", ready: 4 }, { component: "Tank", ready: 10 }]);
    const text = draftReply({ fromName: "Hatem", subject: "x", answer: "", items: requestItems(["44003E19M14", "44004E13M12"], [o]) }, null);
    expect(text).toContain("- 44003E19M14: 6 left (short: Core frame 6), expected 24-Dec. Material shortage.");
    expect(text).toContain("- Not on our plans: 44004E13M12.");
  });
  it("overdue and due by the day: open requests only", () => {
    expect(isOverdue({ status: "new", due: "2026-12-15" }, "2026-12-16")).toBe(true);
    expect(isOverdue({ status: "answered", due: "2026-12-15" }, "2026-12-16")).toBe(false);
    expect(isDueBy({ status: "doing", due: "2026-12-16" }, "2026-12-16")).toBe(true);
    const md = requestsDueMarkdown([
      { id: 2, fromName: "Hatem", subject: "B", due: "2026-12-16", status: "new", priority: "high" },
      { id: 1, fromName: "Hatem", subject: "A", due: "2026-12-14", status: "doing", priority: "normal" },
      { id: 3, fromName: "Hatem", subject: "C", due: "2026-12-14", status: "closed", priority: "normal" },
    ], "2026-12-16");
    expect(md.split("\n")).toEqual(["- #1 A (Hatem) · overdue since 2026-12-14 · In progress", "- #2 B (Hatem) · due today · high · New"]);
  });
});
