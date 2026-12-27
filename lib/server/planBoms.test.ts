import { expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("./orderBoard", () => ({ duesOf: () => ({}) }));
const rows = { TR: [{ mo: "T1", bom: "B1", held: "" }, { mo: "T2", bom: "B2", held: "" }], LV: [{ mo: "L1", bom: "P1", held: "closed" }, { mo: "L2", bom: "P2", held: "" }], MB: [] };
vi.mock("@/lib/domain/orderBoard", () => ({ orderBoardOf: (line: keyof typeof rows) => ({ rows: rows[line] }) }));
vi.mock("@/lib/domain/lv", () => ({ rowsOfLine: () => [] }));

import { planBomOf } from "./planBoms";

const run = { tr: [], lv: [{ mo: "L1", fgCode: "FG-9" }, { mo: "L2", fgCode: "FG-9" }] } as unknown as Parameters<typeof planBomOf>[0];
const ask = { line: "TR" as const, bom: "", fg: "", mo: "", placedMo: "" };

it("a row's BoM and line are its order's; an FG alone takes its open order's; one on no plan keeps what it wrote", () => {
  const of = planBomOf(run, "2026-12-26");
  expect(of({ ...ask, bom: "B1", placedOn: [{ mo: "L1" }] } as unknown as Parameters<typeof of>[0])).toEqual({ line: "LV", bom: "P1" });
  expect(of({ ...ask, bom: "B1", mo: "T2" })).toEqual({ line: "TR", bom: "B1" });
  expect(of({ ...ask, line: "LV", fg: "FG-9" })).toEqual({ line: "LV", bom: "P2" });
  expect(of({ ...ask, bom: "X9" })).toEqual({ line: "TR", bom: "X9" });
});
