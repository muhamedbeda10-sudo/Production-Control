import { expect, it } from "vitest";
import { DASH_STAGES, type DashView } from "./dashboard";
import { linePiles, throughStage } from "./waitingPiles";

const view = (line: "TX" | "MB", planned: number, through: Partial<Record<string, number>>) => ({
  lines: [{ key: line, planned }],
  stages: [{ line, cells: DASH_STAGES.map((s) => (through[s] === undefined ? { text: "", share: null } : { text: `${through[s]} / ${planned}`, share: 0 })) }],
}) as unknown as Pick<DashView, "lines" | "stages">;

it("splits a line's plan by the station each unit needs next, adding up to the plan", () => {
  const { piles } = linePiles(view("TX", 100, { Cutting: 60, Welding: 50, Painting: 30, Delivery: 20 }), "TX");
  expect(piles.map((p) => p.qty)).toEqual([40, 10, 20, 10, 20]);
  expect(piles.reduce((n, p) => n + (p.qty ?? 0), 0)).toBe(100);
});

it("says a later stage ahead of the one before, and a delivery nobody records", () => {
  const { piles } = linePiles(view("MB", 1000, { Cutting: 200, Welding: 260, Painting: 60 }), "MB");
  expect(piles.find((p) => p.key === "weld")).toMatchObject({ qty: 0, note: "Weld is 60 ahead of cut: check papers" });
  expect(piles.find((p) => p.key === "deliver")?.qty).toBeNull();
});

it("reads the units out of the engine's words", () => {
  expect(throughStage({ text: "863 / 1,359", share: 0.6 } as never)).toBe(863);
  expect(throughStage({ text: "9,752 / 12,000", share: 0.6 } as never)).toBe(9752);
  expect(throughStage(undefined)).toBeNull();
});
