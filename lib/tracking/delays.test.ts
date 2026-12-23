import { describe, expect, it } from "vitest";
import { delaysOf, delaysOfMo, latestNotes, notedOrders, noteRowOf, noteSaysDone, type DelayRow } from "./delays";
import { serialOf } from "@/lib/domain/dates";
import type { OrderFigures } from "./engine";

// #1006: every delay note kept as a row, with its MO as it stands now.

const s = (d: string) => serialOf(d)!;
const order = (o: Partial<OrderFigures>): OrderFigures => ({ key: "1", lineLabel: "TX", project: "SO1", soi: "SOI-1", mo: "MO-1", moKey: "MO-1 | SOI-1", product: "1000 kVA", fgCode: "FG-1",
  status: "Delayed", dueDate: s("2026-12-10"), expectedDelivery: s("2026-12-20"), ...o } as OrderFigures);
const note = (id: number, day: string, reason: string, expected: string | null, moKey = "MO-1 | SOI-1") =>
  ({ id, cells: [s(day), moKey, reason, "-", expected ? s(expected) : "-"], by: "Beda", at: new Date(`${day}T08:00:00Z`) });

describe("#1006 delaysOf", () => {
  it("numbers an MO's notes as revisions with the expected day before, newest first, and adds a delayed MO with no note", () => {
    const rows = delaysOf([note(2, "2026-12-14", "Material", "2026-12-18"), note(1, "2026-12-12", "Machine capacity", "2026-12-15")],
      [order({}), order({ key: "2", mo: "MO-2", moKey: "MO-2 | SOI-2", soi: "SOI-2" })], new Map(), "2026-12-16");
    expect(rows.map((r) => [r.mo, r.revision, r.reason, r.expected, r.before, r.latest, r.state])).toEqual([
      ["MO-2", 0, "", null, null, true, "Open"],
      ["MO-1", 2, "Material", "2026-12-18", "2026-12-15", true, "Open"],
      ["MO-1", 1, "Machine capacity", "2026-12-15", null, false, "Open"],
    ]);
    expect(rows[1]).toMatchObject({ line: "TR", due: "2026-12-10", expectedNow: "2026-12-20", lateDue: 6, lateExpected: -2, finished: null });
  });
  it("closes a finished MO at its first Completed day and keeps a note of an MO no longer on the plans", () => {
    const rows = delaysOf([note(1, "2026-12-08", "Manpower", "2026-12-12"), note(3, "2026-12-09", "Drawing", null, "MO-9 | -")],
      [order({ status: "Completed" })], new Map([["MO-1 | SOI-1", "2026-12-13"]]), "2026-12-16");
    const one = rows.find((r) => r.mo === "MO-1")!;
    expect(one).toMatchObject({ state: "Closed", finished: "2026-12-13", lateDue: 3, lateExpected: 1, expectedNow: null });
    expect(rows.find((r) => r.mo === "MO-9")).toMatchObject({ state: "Not on the plans", soi: "", lateExpected: null });
    expect(delaysOfMo(rows, "mo-1").map((r) => r.id)).toEqual([1]);
  });
});

it("hears a note that says the order is done (#1256)", () => {
  expect(noteSaysDone({ reason: "", action: "DOne , Today delivery" })).toBe(true);
  expect(noteSaysDone({ reason: "", action: "Not finished, waiting for steel" })).toBe(false);
  expect(noteSaysDone({ reason: "", action: "Will be completed Sunday" })).toBe(false);
  expect(noteSaysDone({ reason: "Material", action: "Welding stud" })).toBe(false);
});

it("keeps each MO's latest note up to the day (#1271)", () => {
  const n = (mo: string, noted: string | null, revision = 1) => ({ mo, noted, revision }) as DelayRow;
  const out = latestNotes([n("PF01/MO/1", "2026-12-06"), n("pf01/mo/1", "2026-12-08"), n("PF01/MO/1", "2026-12-23"), n("PF01/MO/2", null)], "2026-12-22");
  expect(out["PF01/MO/1"].noted).toBe("2026-12-08");
  expect(out["PF01/MO/2"].noted).toBeNull();
});

describe("the delay record, an order a row (#1281)", () => {
  const blank = { ...note(3, "2026-12-15", "Drawing", null), cells: [s("2026-12-15"), "MO-1 | SOI-1", "Drawing", "", ""] };
  const planned = { ...note(2, "2026-12-14", "Material", null), cells: [s("2026-12-14"), "MO-1 | SOI-1", "Material", "Steel on Sunday", "-"] };
  const rows = delaysOf([note(1, "2026-12-12", "Machine capacity", null), planned, blank, note(4, "2026-12-08", "Manpower", null, "MO-3 | SOI-3")],
    [order({}), order({ key: "2", mo: "MO-2", moKey: "MO-2 | SOI-2", dueDate: s("2026-12-01") })], new Map(), "2026-12-16");
  it("holds every note, the latest order first, and a late order nobody noted", () => {
    const list = notedOrders(rows);
    expect(list.map((o) => [o.now.mo, o.notes.map((n) => n.id)])).toEqual([["MO-2", []], ["MO-1", [3, 2, 1]], ["MO-3", [4]]]);
    expect(list.flatMap((o) => o.notes)).toHaveLength(rows.filter((r) => r.noteId !== null).length);
  });
  it("keeps the older note's plan where the new one left it blank, and finds an order by an earlier note's words", () => {
    const [one] = notedOrders(rows, "sunday");
    expect(one.now).toMatchObject({ mo: "MO-1", reasonNow: "Drawing", planNow: "Steel on Sunday", action: "" });
    expect(notedOrders(rows, "sunday")).toHaveLength(1);
  });
  it("opens the form on what stands, so saving it never clears an older note's plan or day", () => {
    const dated = { ...note(1, "2026-12-14", "Material", "2026-12-18"), cells: [s("2026-12-14"), "MO-1 | SOI-1", "Material", "Steel on Sunday", s("2026-12-18")] };
    expect(noteRowOf(notedOrders(delaysOf([dated, blank], [order({})], new Map(), "2026-12-16"))[0].now))
      .toMatchObject({ reason: "Drawing", action: "Steel on Sunday", expected: "2026-12-18", expectedTyped: true });
    expect(noteRowOf(notedOrders(delaysOf([dated, note(2, "2026-12-15", "Drawing", null)], [order({})], new Map(), "2026-12-16"))[0].now))
      .toMatchObject({ expected: "2026-12-20", expectedTyped: false });
  });
});
