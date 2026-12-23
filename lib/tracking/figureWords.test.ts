import { describe, expect, it } from "vitest";
import { orderHow } from "@/lib/domain/orderFigures";
import { papersHow } from "./papersNudge";
import { linePiles, pilesHow } from "./waitingPiles";

// "Every figure explains itself" (#1273): the lines of a card add up to the figure they stand under.
const n = (v: string) => Number(v.replaceAll(",", ""));
const adds = (lines: { value: string }[] | undefined) => {
  const v = (lines ?? []).map((l) => n(l.value));
  expect(v.slice(0, -1).reduce((a, b) => a + b, 0)).toBe(v.at(-1));
};
const line = (key: "TX" | "MB", planned: number, texts: string[]) =>
  linePiles({ lines: [{ key, planned }], stages: [{ line: key, name: key, cells: texts.map((text) => ({ share: text ? 0.5 : null, text })) }] } as unknown as Parameters<typeof linePiles>[0], key);

describe("the cards of the main figures", () => {
  it("a line's piles add up to its plan, a stage ahead of the one before taken off once", () => {
    for (const cut of [30, 50]) adds(pilesHow(line("MB", 100, [`${cut} / 100`, "", "40 / 100", "10 / 100", ""])).lines);
    adds(pilesHow(line("TX", 100, ["90 / 100", "", "60 / 100", "30 / 100", "20 / 100"])).lines);
  });
  it("papers and an order's units left add up, and nothing missing reads 0", () => {
    adds(papersHow({ expected: 26, received: 22, missing: Array.from({ length: 4 }, () => ({ dept: "Cutting", line: "TR", shift: "Day" as const })) }).lines);
    expect(papersHow({ expected: 3, received: 3, missing: [] }).lines?.[1].value).toBe("0");
    for (const l of ["TR", "LV", "MB"] as const) adds(orderHow(l, { ordered: 20, finished: 8, delivered: null, left: 12 }).left.lines);
  });
});
