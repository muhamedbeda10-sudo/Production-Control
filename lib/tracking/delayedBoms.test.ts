import { describe, expect, it } from "vitest";
import { delayedBomRows } from "./delayedBoms";
import type { MgmtRow } from "./managementReport";
import type { OrderParts } from "./engine/types";

const st = (stage: string, plan: number, done: number) => ({ stage, plan, done, left: plan - done, nextUnit: null, parts: [], madeDay: 0, madeNight: 0 });
const row = (key: string, mo: string, over: Partial<MgmtRow> = {}) => ({ line: "TR", key: `TR|${key}`, mo, fg: "FG-1", product: "1000 kVA", status: "Delayed", due: "2026-12-01", expected: null, expectedTyped: false, reason: "", action: "", ...over }) as MgmtRow;
const block = (key: string, components: OrderParts["components"]) => ({ key, line: "TX", mo: key, soi: "", fgBom: "FG-1", month: "", plannedQty: 2, status: "", bom: "12011", components, outside: [] }) as unknown as OrderParts;

describe("delayedBomRows (#1083)", () => {
  it("pools a BoM's delayed MOs per component, every transformer component in TN TC CB CF order", () => {
    const rows = delayedBomRows(
      [row("a", "MO-A"), row("b", "MO-B")],
      [
        block("a", [{ component: "Tank", stages: [st("Cutting", 1, 1), st("Painting", 1, 1), st("Delivery", 1, 0)] }, { component: "Core", stages: [st("Cutting", 1, 0), st("Delivery", 1, 0)] }]),
        block("b", [{ component: "Tank", stages: [st("Cutting", 1, 0), st("Delivery", 1, 0)] }]),
      ],
      [{ key: "a", component: "Tank", due: 46000, since: 45990 }, { key: "b", component: "Tank", due: 46001, since: null }],
      "2026-12-16",
    );
    expect(rows.map((r) => r.comp)).toEqual(["TN", "TC", "CB", "CF"]);
    const tn = rows[0];
    expect(tn).toMatchObject({ bom: "12011", mos: 2, left: 2, waitingAt: "Cutting" });
    expect(tn.daysLate).toBeGreaterThan(0);
    expect(rows[1]).toMatchObject({ left: null, due: null, waitingAt: null });
    expect(rows[3]).toMatchObject({ component: "Core", left: 1, waitingAt: "Cutting" });
    expect(rows[0].bomLate).toBe(tn.daysLate);
  });
  it("names a transformer's Delivery wait MTR", () => {
    const rows = delayedBomRows([row("a", "MO-A")], [block("a", [{ component: "Cable Box", stages: [st("Painting", 1, 1), st("Delivery", 1, 0)] }])], [], "2026-12-16");
    expect(rows.find((r) => r.comp === "CB")).toMatchObject({ waitingAt: "MTR", left: 1 });
  });
});
