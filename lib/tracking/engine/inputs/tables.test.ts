import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { readInputsFile } from "../../numberLock";
import { PLAN } from "../layout";
import { BOX_PLAN_COLS, TX_PLAN_COLS, planBands } from "./tables";

const inp = readInputsFile(fileURLToPath(new URL("../../../../tests/fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url)));

describe("the plans' columns", () => {
  it("the screens' plan fields sit where the rules count them (layout.ts PLAN)", () => {
    const { TX, MB, LV } = PLAN;
    expect([TX_PLAN_COLS.fg, TX_PLAN_COLS.qty, TX_PLAN_COLS.soi, TX_PLAN_COLS.mo, TX_PLAN_COLS.bom, TX_PLAN_COLS.month, TX_PLAN_COLS.planStatus, TX_PLAN_COLS.kva, TX_PLAN_COLS.rating])
      .toEqual([TX.fg, TX.qty, TX.soi, TX.mo, TX.bom, TX.month, TX.status, TX.kva, TX.rating]);
    for (const P of [MB, LV]) expect([BOX_PLAN_COLS.fg, BOX_PLAN_COLS.qty, BOX_PLAN_COLS.soi, BOX_PLAN_COLS.mo, BOX_PLAN_COLS.month, BOX_PLAN_COLS.product]).toEqual([P.fg, P.qty, P.soi, P.mo, P.week, P.product]);
  });

  it("every done column of each plan is named by its part and stage", () => {
    const bands = (line: "TX" | "MB" | "LV") => planBands(line, inp.plans[line], PLAN[line].doneFrom, PLAN[line].doneTo);
    for (const line of ["TX", "MB", "LV"] as const) expect(bands(line)).toHaveLength(PLAN[line].doneTo - PLAN[line].doneFrom + 1);
    expect([...new Set(bands("TX").map((b) => b.part))]).toEqual(["Core", "Top Cover", "Tank", "Cable Box", "Mono Box", "Arrester Bracket", "Fins", "Mono Frame", "Drain Valve"]);
    expect(bands("MB").filter((b) => b.part === "BODY").map((b) => b.stage)).toEqual(["Cutting", "Pressing", "Welding", "Painting", "Delivery"]);
    expect([...new Set(bands("LV").map((b) => b.part))]).toEqual(["ENCLOSURE", "SKID BASE"]);
  });
});
