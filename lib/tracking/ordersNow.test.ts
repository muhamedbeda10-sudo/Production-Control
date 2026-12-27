import { describe, expect, it } from "vitest";
import { finishedRows, finishKey, workByOrder, workingRows, type WorkedOrder } from "./ordersNow";

type Row = Parameters<typeof workByOrder>[0][number];
const went = (at: "orders" | "waiting" | "step" | "outside", outside = 0) => ({ orders: 0, waiting: 0, outside, nothing: 0, step: 0, already: 0, at });
const row = (qty: number, more: Partial<Row> = {}): Row => ({ line: "TR", stage: "Welding", machine: "", qty, partsNo: "", part: "Tank", note: "", placedMo: "PF01/MO/1", went: went("orders"), voided: null, ...more });
const known = new Set(["PF01/MO/1", "PF01/MO/2"]);

describe("the pieces of a day by the order they went on", () => {
  it("adds a machine's rows together and leaves voided rows out", () => {
    const { by, off } = workByOrder([row(5, { machine: "Bodor 1 (B4-09)", stage: "Cutting" }), row(7, { machine: "Bodor 1", stage: "Cutting" }), row(3), row(9, { voided: { at: "", by: null, reason: null } })], known);
    expect(by.get("PF01/MO/1")).toEqual([{ stage: "Cutting", machine: "Bodor 1", pieces: 12 }, { stage: "Welding", machine: "", pieces: 3 }]);
    expect(off).toEqual([]);
  });
  it("parts a row over its orders by the units on each, losing no piece", () => {
    const { by, off } = workByOrder([row(40, { placedOn: [{ mo: "PF01/MO/1", units: 1 }, { mo: "PF01/MO/2", units: 2 }], went: went("outside", 9) })], known);
    const [a, b] = ["PF01/MO/1", "PF01/MO/2"].map((mo) => by.get(mo)![0].pieces);
    expect([a, b]).toEqual([10, 21]);
    expect(off).toEqual([{ line: "TR", why: "outside", pieces: 9 }]);
  });
  it("says what stands on no one order, sheets apart", () => {
    expect(workByOrder([row(4, { placedMo: "", went: went("step") }), row(3, { placedMo: "", went: { ...went("orders"), at: "already" } }), row(6, { placedMo: "", went: went("waiting") }), row(8, { extra: "Repair" }), row(2, { extra: "Other", note: "2 sheets" })], known).off)
      .toEqual([{ line: "TR", why: "step", pieces: 4 }, { line: "TR", why: "already", pieces: 3 }, { line: "TR", why: "waiting", pieces: 6 }, { line: "TR", why: "outside", pieces: 8 }]);
  });
  it("puts the late first, one row an order, and says Finished only of one Area 2 has", () => {
    const o = (mo: string, more: Partial<WorkedOrder>) => ({ key: mo, mo, bom: "", soi: "", customer: "", line: "TR", type: "", due: null, daysLate: null, left: 5, required: 9, urgent: false, held: "Cut", holds: "x", made: 0, ...more }) as WorkedOrder;
    const { rows } = workingRows([row(50), row(2, { placedMo: "PF01/MO/2" })], [o("PF01/MO/1", { left: 0, held: "closed" }), o("PF01/MO/2", { daysLate: 3 }), o("PF01/MO/2", { key: "month before" })]);
    expect(rows.map((r) => [r.key, r.pieces, r.next, r.holds])).toEqual([["PF01/MO/2", 2, "Cutting", "x"], ["PF01/MO/1", 50, "Finished", ""]]);
  });
});

describe("the finished orders", () => {
  const cells = (done: number) => ({ Tank: { need: 4, segments: [{ stage: "Delivered", done }] } }) as never;
  const o = (mo: string, more: object = {}) => ({ key: mo, mo, bom: "", soi: "S-1", customer: "", months: [], required: 4, left: 0, due: null, held: "closed" as const, cells: cells(4), line: "TR" as const, type: "", ...more });
  it("says which finished it is: here, handed over, or made; the newest first", () => {
    const k = (mo: string) => finishKey(mo, "S-1");
    const rows = finishedRows([o("A"), o("B"), o("C", { held: "made", cells: cells(1) }), o("D", { line: "MB", cells: {} }), o("E", { left: 1 }), o("F", { required: 0 })],
      { days: { made: new Map([[k("A"), "2026-03-01"], [k("C"), "2026-03-02"], [k("D"), "2026-03-03"]]), completed: new Map([[k("A"), "2026-03-04"], [k("B"), "2026-03-02"]]) }, closed: new Map([["A", { rows: 2, done: 2 }], ["B", { rows: 2, done: 1 }]]) });
    expect(rows.map((r) => [r.mo, r.kind, r.here, r.madeOn, r.handedOn, r.closing])).toEqual([
      ["A", "handed", 0, "2026-03-01", "2026-03-04", "closed"], ["D", "made", 0, "2026-03-03", null, "none"], ["B", "handed", 0, null, "2026-03-02", "logged"], ["C", "here", 3, "2026-03-02", null, "none"],
    ]);
  });
});
