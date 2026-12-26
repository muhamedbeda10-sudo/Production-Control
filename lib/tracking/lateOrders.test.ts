import { describe, expect, it } from "vitest";
import { serialOf } from "@/lib/domain/dates";
import { lateOrders } from "./lateOrders";

// made-up orders: the repository is public
const o = (mo: string, status: string, due: string | null, tab = "TX") => ({ moKey: `${mo} | S`, mo, tab, status, dueDate: due ? serialOf(due)! : "" }) as Parameters<typeof lateOrders>[0][number];
const note = (mo: string, noted: string, reason: string, action = "", revision = 1) => ({ moKey: `${mo} | S`, noted, revision, reason, action , dayNow: null as string | null });
const DAY = "2026-01-10";

describe("the one late list", () => {
  it("Delayed and past its due day; the due day itself is not late", () => {
    expect(lateOrders([o("A", "Delayed", "2026-01-04"), o("B", "Delayed", DAY), o("C", "In Progress", "2026-01-01"), o("D", "Delayed", null)], [], DAY).map((r) => [r.mo, r.daysLate])).toEqual([["A", 6]]);
  });

  it("none late", () => expect(lateOrders([], [], DAY)).toEqual([]));

  it("the last reason picked from the list counts, whatever was written after it", () => {
    const [a] = lateOrders([o("A", "Delayed", "2026-01-04")], [note("A", "2026-01-05", "machine capacity"), note("A", "2026-01-07", "done", "Leaves tomorrow", 2)], DAY);
    expect(a).toMatchObject({ reason: "Machine capacity", words: "done: Leaves tomorrow" });
  });

  it("the day it was promised for is the one that stands after its newest note", () => {
    const said = [{ ...note("A", "2026-01-05", "Quality"), dayNow: "2026-01-08" }, { ...note("A", "2026-01-07", "Quality", "", 2), dayNow: "2026-01-12" }];
    expect(lateOrders([o("A", "Delayed", "2026-01-04")], said, DAY)[0].promised).toBe("2026-01-12");
    expect(lateOrders([o("A", "Delayed", "2026-01-04")], [], DAY)[0].promised).toBeNull();
  });

  it("words alone are no reason", () => {
    expect(lateOrders([o("A", "Delayed", "2026-01-04")], [note("A", "2026-01-05", "Waiting for them")], DAY)[0]).toMatchObject({ reason: null, words: "Waiting for them" });
  });

  it("an older day does not read a later note", () => {
    expect(lateOrders([o("A", "Delayed", "2026-01-04")], [note("A", "2026-01-11", "Quality")], DAY)[0].reason).toBeNull();
  });

  it("an MO planned twice is one order, its latest record", () => {
    expect(lateOrders([o("A", "Delayed", "2026-01-08"), o("A", "Delayed", "2026-01-04")], [], DAY).map((r) => r.daysLate)).toEqual([6]);
  });
});
