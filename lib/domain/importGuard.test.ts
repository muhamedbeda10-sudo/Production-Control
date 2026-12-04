import { describe, expect, it } from "vitest";
import {
  addOnTopRefusal, createTopUp, dayGroupKey, importFileRef, isSha256, onDayOf, priorWords, recordedOn, topUpLines, topUpNote, topUpWords,
  type DayRecordedRow, type DayScope, type PriorImport, type TopUpLine,
} from "./importGuard";

const SHA = "a".repeat(64);
const DAY = "2026-11-23";
const prior = (o: Partial<PriorImport> = {}): PriorImport => ({ id: 1, atISO: "2026-11-24T12:05:00.000Z", by: "Ali", about: "the report of 2026-11-23", lines: 42, again: false, ...o });
const row = (o: Partial<DayRecordedRow>): DayRecordedRow => ({ dayISO: DAY, dept: "Welding", item: "CF", mo: "MO/1", bom: "B1", shift: "S9", qty: 0, ...o });
const mo = (m: string, o: Partial<DayScope> = {}): DayScope => ({ dayISO: DAY, dept: "Welding", item: "CF", mo: m, bom: "B1", ...o });
const bom = (b: string, mos: string[], o: Partial<DayScope> = {}): DayScope => ({ dayISO: DAY, dept: "Welding", item: "CF", bom: b, mos, ...o });
const line = (key: string, scope: DayScope, qty: number): TopUpLine => ({ key, scope, qty });

describe("the file", () => {
  it("is known by a SHA-256 in lower-case hex, nothing else", () => {
    expect(isSha256(SHA)).toBe(true);
    expect(isSha256(SHA.toUpperCase())).toBe(false);
    expect(isSha256(SHA.slice(1))).toBe(false);
    expect(isSha256(null)).toBe(false);
  });
  it("is held to its shape as a save names it", () => {
    expect(importFileRef({ sha256: SHA, name: "Daily 23 Nov.xlsx", size: 1200, importId: 7 })).toEqual({ sha256: SHA, name: "Daily 23 Nov.xlsx", size: 1200, importId: 7 });
    expect(importFileRef({ sha256: SHA, size: -4, importId: "x" })).toEqual({ sha256: SHA, name: "", size: 0, importId: null });
    expect(importFileRef({ sha256: "nope" })).toBeNull();
    expect(importFileRef(undefined)).toBeNull();
  });
  it("says who saved from it, when and as what", () => {
    const now = new Date("2026-11-25T08:00:00Z");
    expect(priorWords(prior(), now)).toBe("24 Nov 14:05 by Ali — the report of 2026-11-23 · 42 lines");
    expect(priorWords(prior({ by: null, about: null, lines: 1 }), now)).toBe("24 Nov 14:05 by someone · 1 line");
  });
});

describe("adding on top", () => {
  it("is anyone's choice on a new file, an admin's alone on one already saved from", () => {
    expect(onDayOf("add")).toBe("add");
    expect(onDayOf(undefined)).toBe("missing");
    expect(onDayOf("anything")).toBe("missing");
    expect(addOnTopRefusal([], { isAdmin: false, onDay: "add" })).toBeNull();
    expect(addOnTopRefusal([prior()], { isAdmin: false, onDay: "missing" })).toBeNull();
    expect(addOnTopRefusal([prior()], { isAdmin: true, onDay: "add" })).toBeNull();
    expect(addOnTopRefusal([prior()], { isAdmin: false, onDay: "add" }, "report")).toMatch(/This report was already saved from .*by Ali.*only an admin/);
  });
});

describe("what the day already holds", () => {
  const rows = [
    row({ qty: 3 }), row({ qty: 2 }), row({ qty: -1 }),
    row({ mo: "MO/2", qty: 4 }), row({ mo: "MO/9", bom: "B9", qty: 7 }),
    row({ dept: "Cut", qty: 10 }), row({ item: "TC", qty: 10 }), row({ dayISO: "2026-11-22", qty: 10 }),
    row({ mo: null, bom: "B1", qty: 1 }),
  ];
  it("sums an order's rows of the same item, stage and day — corrections taken off", () => {
    expect(recordedOn(rows, mo("MO/1"))).toBe(4);
    expect(recordedOn(rows, mo("MO/3"))).toBe(0);
  });
  it("sums a BOM's rows: those filed under the BOM and those on its orders", () => {
    // MO/1 (4) + MO/2 (4) + the row with no MO (1) by the BOM; MO/9 by being one of its orders
    expect(recordedOn(rows, bom("B1", ["MO/1", "MO/2"]))).toBe(9);
    expect(recordedOn(rows, bom("BX", ["MO/9"]))).toBe(7);
  });
  it("reads the shift a save goes on alone — a night sheet is not judged against the day shift's rows; a delivery reads the rows with none", () => {
    const day = [row({ qty: 6 }), row({ qty: 2, shift: "S11" }), row({ qty: 1, shift: null })];
    expect(recordedOn(day, mo("MO/1"))).toBe(9); // no shift picked: the whole day
    expect(recordedOn(day, mo("MO/1"), "S9")).toBe(6);
    expect(recordedOn(day, mo("MO/1"), "S11")).toBe(2);
    const delivered = [row({ dept: "Delivered", qty: 3, shift: null }), row({ dept: "Delivered", qty: 4 })];
    expect(recordedOn(delivered, { ...mo("MO/1"), dept: "Delivered" }, "S11")).toBe(3);
  });
  it("never reads below nothing", () => {
    expect(recordedOn([row({ qty: -5 })], mo("MO/1"))).toBe(0);
  });
  it("groups the lines that share a day's total", () => {
    expect(dayGroupKey(mo("MO/1"))).toBe(dayGroupKey(mo("MO/1", { bom: "other" })));
    expect(dayGroupKey(mo("MO/1"))).not.toBe(dayGroupKey(mo("MO/1", { dept: "Cut" })));
    expect(dayGroupKey(mo("MO/1"))).not.toBe(dayGroupKey(bom("B1", ["MO/1"])));
  });
});

describe("the top-up", () => {
  const held = (figures: Record<string, number>) => (s: DayScope) => figures[s.mo ?? `bom:${s.bom}`] ?? 0;

  it("adds everything on a day that holds nothing", () => {
    const ups = topUpLines([line("a", mo("MO/1"), 5)], [], held({}), "missing");
    expect(ups.get("a")).toEqual({ add: 5, held: 0, holds: 0 });
  });

  it("adds nothing when the same report is saved again", () => {
    const ups = topUpLines([line("a", mo("MO/1"), 5), line("b", mo("MO/2"), 3)], [], held({ "MO/1": 5, "MO/2": 3 }), "missing");
    expect(ups.get("a")).toEqual({ add: 0, held: 5, holds: 5 });
    expect(ups.get("b")).toEqual({ add: 0, held: 3, holds: 3 });
  });

  it("adds only what is missing when the Floor already typed part of it", () => {
    expect(topUpLines([line("a", mo("MO/1"), 5)], [], held({ "MO/1": 3 }), "missing").get("a")).toEqual({ add: 2, held: 3, holds: 3 });
    // the day holds more than the report: left as it is
    expect(topUpLines([line("a", mo("MO/1"), 5)], [], held({ "MO/1": 8 }), "missing").get("a")).toEqual({ add: 0, held: 8, holds: 8 });
  });

  it("counts two lines of one order, item and stage as the report's total for it", () => {
    const lines = [line("a", mo("MO/1"), 3), line("b", mo("MO/1"), 2)];
    // a fresh day: both go in, the second on what the first left
    expect([...topUpLines(lines, [], held({}), "missing").values()]).toEqual([{ add: 3, held: 0, holds: 0 }, { add: 2, held: 0, holds: 3 }]);
    // saved again: neither
    expect([...topUpLines(lines, [], held({ "MO/1": 5 }), "missing").values()].map((t) => t.add)).toEqual([0, 0]);
    // the day holds 4 of the 5: one more, whichever line carries it
    expect([...topUpLines(lines, [], held({ "MO/1": 4 }), "missing").values()].map((t) => t.add)).toEqual([1, 0]);
  });

  it("finishes a report half saved: the lines already saved from this popup are part of its total", () => {
    // line a (3) was saved a moment ago and is in the day's figure; line b (2) was refused then and is saved now
    const ups = topUpLines([line("b", mo("MO/1"), 2)], [{ scope: mo("MO/1"), qty: 3 }], held({ "MO/1": 3 }), "missing");
    expect(ups.get("b")).toEqual({ add: 2, held: 3, holds: 3 });
  });

  it("goes on top when that is chosen, judged against nothing", () => {
    expect(topUpLines([line("a", mo("MO/1"), 5)], [], held({ "MO/1": 5 }), "add").get("a")).toEqual({ add: 5, held: 5, holds: null });
  });

  it("leaves a refused line out of the others' figures", () => {
    const a = line("a", mo("MO/1"), 3);
    const b = line("b", mo("MO/1"), 2);
    const t = createTopUp([a, b], [], held({}), "missing");
    expect(t.plan(a)).toMatchObject({ add: 3, holds: 0 });
    // a was refused (never written): b is still judged against the day as it was
    expect(t.plan(b)).toMatchObject({ add: 2, holds: 0 });
    t.wrote(b, 2);
    expect(t.plan(a)).toMatchObject({ add: 3, holds: 2 });
  });

  it("tells a BOM's figure after its own orders were written in the same save, and not an order's after its BOM was spread", () => {
    const one = line("mo", mo("MO/1"), 3);
    const group = line("bom", bom("B1", ["MO/1", "MO/2"]), 5);
    const t = createTopUp([one, group], [], held({}), "missing");
    t.wrote(one, t.plan(one).add);
    expect(t.plan(group)).toMatchObject({ add: 5, holds: 3 });

    const back = createTopUp([group, one], [], held({}), "missing");
    back.wrote(group, back.plan(group).add);
    expect(back.plan(one)).toMatchObject({ add: 3, holds: null });
  });

  it("says in words what a line adds, and what its row keeps of it", () => {
    expect(topUpWords(5, { add: 5, held: 0, holds: 0 }, "missing")).toBeNull();
    expect(topUpWords(5, undefined, "missing")).toBeNull();
    expect(topUpWords(5, { add: 0, held: 5, holds: 5 }, "missing")).toMatch(/Already on the Daily log.*\(5\).*nothing is added/);
    expect(topUpWords(5, { add: 2, held: 3, holds: 3 }, "missing")).toMatch(/already holds 3 — only the 2 missing are added/);
    expect(topUpWords(5, { add: 5, held: 3, holds: null }, "add")).toMatch(/already holds 3 — these 5 go on top \(8 in all\)/);
    expect(topUpNote(5, { add: 5, held: 0, holds: 0 }, "missing")).toBeNull();
    expect(topUpNote(5, { add: 2, held: 3, holds: 3 }, "missing")).toBe("the day already held 3: 2 of the report's 5 added");
    expect(topUpNote(5, { add: 5, held: 3, holds: null }, "add")).toBe("added on top of the day's 3 (chosen at import)");
  });
});
