import { describe, expect, it } from "vitest";
import { chartOf, type ChartIn } from "./chart";
import type { Rows } from "./madeBook";

const rows = (list: Record<string, unknown>[], format: Record<string, Rows["columns"][number]["format"]> = {}): Rows => ({ columns: Object.keys(list[0] ?? {}).map((id) => ({ id, label: id, format: format[id] ?? (typeof list[0][id] === "number" ? "int" : "text") })), rows: list });
const ask = (more: Partial<ChartIn>): ChartIn => ({ title: "t", form: "bar", x: "machine", y: ["pieces"], ...more });
const draw = (i: ChartIn, r: Rows) => JSON.parse(chartOf(i, r, i.title, [], "")) as { data: Record<string, unknown>[]; series: string[]; unit: string };

describe("a chart in the chat (#1419)", () => {
  it("draws the rows as they were read, a share as its percentage", () => {
    expect(draw(ask({}), rows([{ machine: "M1", pieces: 4 }, { machine: "M2", pieces: 9 }]))).toMatchObject({ series: ["pieces"], data: [{ name: "M1", pieces: 4 }, { name: "M2", pieces: 9 }] });
    expect(draw(ask({ y: ["done_share"] }), rows([{ machine: "M1", done_share: 0.456 }], { done_share: "pct" }))).toMatchObject({ unit: "%", data: [{ "done share": 45.6 }] });
  });
  it("refuses what would draw nothing or lose rows, with what to change", () => {
    const many = Array.from({ length: 61 }, (_, i) => ({ machine: `M${i}`, pieces: i }));
    expect(() => draw(ask({}), rows([]))).toThrow(/No row fits/);
    expect(() => draw(ask({ y: ["made"] }), rows([{ machine: "M1", pieces: 4 }]))).toThrow(/no column "made".*machine, pieces/);
    expect(() => draw(ask({ y: ["machine"] }), rows([{ machine: "M1", pieces: 4 }]))).toThrow(/no figures/);
    expect(() => draw(ask({}), rows(many))).toThrow(/up to 60 on x, and there are 61/);
    expect(() => draw(ask({}), rows([{ machine: "M1", pieces: 4 }, { machine: "M1", pieces: 5 }]))).toThrow(/more than once/);
    expect(() => draw(ask({ form: "heatmap" }), rows([{ machine: "M1", pieces: 4 }]))).toThrow(/takes series/);
  });
});
