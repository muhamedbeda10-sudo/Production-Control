import { describe, expect, it } from "vitest";
import { orderFlowOf } from "@/lib/domain/orderFlow";
import type { OrderRow } from "@/lib/domain/orderList";
import { monthsAround, orderDatesOf } from "./orderDates";
import { orderMapOf } from "./orderMap";
import type { NeedRow } from "./orderNeeds";

describe("orders over their days", () => {
  it("goes from the first paper to the last component's finish, and knows no end where one has no pace", () => {
    const d = orderDatesOf([{ mo: "M1", firstPaper: "2026-12-05" }, { mo: "M1", firstPaper: "2026-12-03" }], [{ mo: "m1", finish: "2026-12-20" }, { mo: "M1", finish: "2026-12-24" }, { mo: "M2", finish: null }, { mo: "M2", finish: "2026-12-30" }]);
    expect(d).toEqual({ M1: { from: "2026-12-03", to: "2026-12-24" }, M2: { from: null, to: null } });
  });
  it("draws the months around the day, never too far from it", () => {
    expect(monthsAround("2026-12-22", [null, "2026-11-30", "2027-01-05"])).toEqual({ first: "2026-11-01", months: 3 });
    expect(monthsAround("2026-12-22", ["2020-01-01", "2030-01-01"])).toEqual({ first: "2026-10-01", months: 6 });
    expect(monthsAround("2026-12-22", [])).toEqual({ first: "2026-12-01", months: 1 });
  });
});

const order = (mo: string, over: Partial<OrderRow>) => ({ mo, months: ["December 2026"], bom: "B", kva: "100", held: "Cut", heldPart: "Tank", late: null, waits: null, ...over }) as OrderRow;
describe("where the orders stand", () => {
  const f = orderFlowOf([
    order("1", { late: { daysLate: 2 } as OrderRow["late"], waits: { units: 1, parts: ["4"] } }), order("2", {}), order("3", { heldPart: "Top cover" }), order("4", { held: "idle", heldPart: "", kva: "" }),
  ], (k) => `${k} kVA`);
  it("counts every order once between each two columns", () => {
    for (const from of ["kind|", "held|"]) expect(f.links.filter((l) => l.from.startsWith(from)).flatMap((l) => l.rows)).toHaveLength(4);
    expect(f.title).toBe("3 of 4 orders are held at cutting, 2 of them by the tank");
  });
  it("lights the station with the most late orders", () => {
    expect(f.nodes.find((n) => n.id === "held|Cut")?.tone).toBe("danger");
    expect(f.nodes.find((n) => n.id === "held|idle")?.tone).toBe("success");
    expect(f.nodes.find((n) => n.id === "part|Tank")?.under).toBe("1 for a missing part");
  });
  it("puts what is past the first names together, losing none", () => {
    const many = orderFlowOf(Array.from({ length: 12 }, (_, i) => order(String(i), { kva: String(i) })), (k) => k);
    expect(many.nodes.filter((n) => n.column === 0)).toHaveLength(7);
    expect(many.links.filter((l) => l.from.startsWith("kind|")).flatMap((l) => l.rows)).toHaveLength(12);
  });
});

const need = (key: string, over: Partial<NeedRow>): NeedRow => ({ key, name: key, need: 10, stages: [{ stage: "Cut", done: 4 }, { stage: "Weld", done: 2 }], holds: "Cut", left: 8, words: "", parts: [], ...over });
describe("an order's map", () => {
  const part = (label: string, done: number, short: number) => ({ label, perUnit: 1, key: true, cells: { Cut: { done, plan: 10, short } } });
  const m = orderMapOf("M1", { ordered: 10, finished: 2 }, [
    need("Tank", { parts: [part("#1 wall", 4, 1), part("#2 base", 9, 0)] }), need("Box", { left: 3, holds: "Weld" }), need("Cover", { left: 0, holds: null }), need("Fins", { left: 0, holds: null, stages: [{ stage: "Weld", done: 10 }, { stage: "Delivered", done: 7 }] }),
  ], {}, 5);
  it("leads from the station over the missing part to the order", () => {
    expect(m.title).toBe("The tank holds it the most, at cutting");
    expect(m.pieces.filter((p) => p.worst).map((p) => p.name).sort()).toEqual(["Cutting", "M1", "Part 1", "Tank"]);
    expect(m.ties).toContainEqual({ from: "station|Weld", to: "component|Box", tone: "warning", holds: true });
    expect(m.pieces.find((p) => p.name === "Cover")).toMatchObject({ tone: "success", holds: false, under: "Finished" });
  });
  it("says what is done here and still to be delivered", () => {
    expect(m.pieces.find((p) => p.name === "Fins")).toMatchObject({ holds: false, under: "Done here, 3 to deliver" });
  });
  it("ties only pieces it draws, each drawn once", () => {
    const ids = m.pieces.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(m.ties.filter((t) => !ids.includes(t.from) || !ids.includes(t.to))).toEqual([]);
  });
});
