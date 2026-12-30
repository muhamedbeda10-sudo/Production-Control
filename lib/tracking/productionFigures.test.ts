import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ENG, type TrackOutput } from "./engine";
import { readInputsFile } from "./numberLock";
import { SHIFTS } from "./days";

// The production report's figures by name (#802, `result.production`) are the very figures of the sheet-shaped grids the
// number lock pins (`dr`, `mc`, `mtr`): the lock leaves them out until it is next re-taken, so this holds them equal.
const inp = readInputsFile(fileURLToPath(new URL("../../tests/fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url)));
const RUNS = ENG.logDays(inp).slice(0, 3).flatMap((rd) => SHIFTS.map((s) => [rd, s.engine] as const));

type Cell = string | number | boolean | null | undefined;
const textOf = (c: Cell): string => {
  const m = typeof c === "string" ? /^=HYPERLINK\(".*?","(.*)"\)$/.exec(c) : null;
  return String(m ? m[1].replace(/""/g, '"') : c ?? "").replace(/,/g, "");
};
const tagOf = (r: Cell[]) => String(r[0] ?? "");

describe("production report figures (#802)", () => {
  it.each(RUNS)("day %s, shift '%s': department cells, machine rows and the MTR week are the grids' own", (rd, shift) => {
    const out = ENG.computeAll({ ...inp, rd, shift }) as TrackOutput & { dr: { body: Cell[][] }; mc: { rows: Cell[][] }; mtr: { rows: Cell[][] } };
    const { depts, machines, records, mtrWeek } = out.result.production;

    // the department tables: each K / L row's component cells, in order, as the cell shows them ('-' = none)
    let width = 0;
    const grid: string[] = [];
    for (const r of out.dr.body) {
      if (tagOf(r).startsWith("H") && r[1] === "Department" && r.includes("Target / day")) width = r.indexOf("Target / day") - 2;
      if (/^[KL]/.test(tagOf(r))) r.slice(2, 2 + width).forEach((c) => { if (c !== "") grid.push(c === "-" ? "-" : textOf(c)); });
    }
    expect(depts.map((d) => (d.shown === null ? "-" : textOf(d.shown)))).toEqual(grid);
    // every figure with paper rows behind it has them in the records
    const figs = new Set(records.map((x) => x.fig));
    for (const d of depts) if (d.fig) expect(figs.has(d.fig)).toBe(true);
    // a title names one figure (the Sources page and the Excel links pick rows by it)
    expect(new Set(records.map((x) => `${x.fig}|${x.title}`)).size).toBe(new Set(records.map((x) => x.title)).size);

    // Machine Logs: one typed row per machine row of the grid, the same pieces by shift
    const mc = out.mc.rows.filter((r) => /^[PQ]$/i.test(tagOf(r))); // p / q: the banded shade
    expect(machines.map((m) => [m.line, m.fgBom, m.mo, m.part, m.parts, m.day, m.night])).toEqual(
      mc.map((r) => [r[2], r[3], r[4], r[5], r[6], Number(r[7]) || 0, Number(r[8]) || 0]));
    for (const m of machines) expect(records.filter((x) => x.fig === m.key).reduce((t, x) => t + x.pieces, 0)).toBe(m.day + m.night);

    // the week plan vs supplied: the red Gap card and one row per grid row
    const k1 = out.mtr.rows.find((r) => r[0] === "K1"), k2 = out.mtr.rows.find((r) => r[0] === "K2");
    const at = k1 ? k1.findIndex((c) => typeof c === "string" && c.startsWith("Gap · W")) : -1;
    if (!mtrWeek) { expect(at).toBe(-1); return; }
    expect([k1![at], k2![at]]).toEqual(["Gap · W" + mtrWeek.week, mtrWeek.gap]);
    expect(mtrWeek.rows.map((w) => [w.soi, w.mo, w.bom, w.gap])).toEqual(
      out.mtr.rows.filter((r) => /^G$/i.test(tagOf(r))).map((r) => [r[1], r[2], r[3], r[r.length - 3]]));
  }, 120_000);
});

describe("the meter box press cell says what was pressed (ADR 0127, #1305)", () => {
  const rd = ENG.logDays(inp)[0];
  const cellOf = (...parts: string[]) => {
    const press = parts.map((p) => [rd, "Day", "Pressing", "MB Press", "FG-LV-B-DMB-000002", "BODY", 100, "", p, "", ""]);
    const log = inp.log.filter((r) => !(r[0] === rd && /^(pressing|bending)$/i.test(String(r[2])) && r[5] === "BODY"));
    const out = ENG.computeAll({ ...inp, rd, shift: "", log: [...log, ...press] }) as TrackOutput;
    return out.result.production.depts.find((d) => d.group === "MB" && d.dept === "Pressing" && d.component === "BODY");
  };
  it("the box itself (Parts #1), or a row with no Parts #, reads Box", () => {
    expect(cellOf("1")).toMatchObject({ shown: "100 Box", counted: 100 });
    expect(cellOf("")).toMatchObject({ shown: "100 Box", counted: 100 });
  });
  it("top plates (Parts #2) read pcs, alone or beside boxes, with the same figures", () => {
    expect(cellOf("2")).toMatchObject({ shown: "100 pcs", counted: 100 });
    expect(cellOf("1", "2")).toMatchObject({ shown: "200 pcs", counted: 200 });
  });
  it("a bracket beside boxes is neither counted nor named", () => {
    expect(cellOf("1", "3")).toMatchObject({ shown: "100 Box", counted: 100 });
    expect(cellOf("1,3")).toMatchObject({ shown: "100 Box", counted: 100 });
  });
  it("ADR 0152: counts what the press machine made alone: a plate bent on a press brake is bending (Beda 30-12)", () => {
    const row = (stage: string, machine: string, part: string, no: string, qty: number) => [rd, "Day", stage, machine, "FG-LV-B-DMB-000002", part, qty, "", no, "", ""];
    const log = inp.log.filter((r) => !(r[0] === rd && /^(pressing|bending)$/i.test(String(r[2])) && /^(BODY|BOTT)$/.test(String(r[5]))));
    const run = (...rows: ReturnType<typeof row>[]) => (ENG.computeAll({ ...inp, rd, shift: "", log: [...log, ...rows] }) as TrackOutput).result.production;
    const box = row("Pressing", "MB Press", "BODY", "1", 100), plate = row("Bending", "B5-23", "BODY", "2", 40);
    const p = run(box, plate, row("Bending", "MB Press", "BODY", "2", 30), row("Bending", "B5-19", "BOTT", "2", 25));
    const cell = (component: string) => p.depts.find((d) => d.group === "MB" && d.dept === "Pressing" && d.component === component);
    expect(cell("BODY")).toMatchObject({ shown: "130 pcs", pieces: 130, counted: 130 }); // the press by its name too, as the first papers wrote it
    expect(cell("BOTT")).toMatchObject({ pieces: 0, counted: 0 });
    // the rows behind the figure add up to it, and each machine stands under its own stage
    expect(p.records.filter((r) => r.kind === "dept" && r.fig === cell("BODY")!.fig).reduce((n, r) => n + r.pieces, 0)).toBe(130);
    expect(p.records.find((r) => r.fig === cell("BODY")!.fig)!.title).toContain("Pressing");
    const stageOf = (machine: string, part: string) => [...new Set(p.machines.filter((m) => m.line === "MB" && m.machine === machine && m.part === part).map((m) => m.stage))];
    expect([stageOf("MB Press", "BODY"), stageOf("B5-23", "BODY"), stageOf("B5-19", "BOTT")]).toEqual([["Pressing"], ["Bending"], ["Bending"]]);
  });
  it("a plate bent on a press brake still makes its order's units with its box", () => {
    const units = (stage: string, machine: string) => {
      const row = (no: string, s: string, m: string) => [rd, "Day", s, m, "FG-LV-B-DMB-000002", "BODY", 100, "", no, "", ""];
      const log = inp.log.filter((r) => !(r[0] === rd && /^(pressing|bending)$/i.test(String(r[2])) && r[5] === "BODY"));
      const out = ENG.computeAll({ ...inp, rd, shift: "", log: [...log, row("1", "Pressing", "MB Press"), row("2", stage, machine)] }) as TrackOutput;
      return JSON.stringify(out.result.orders);
    };
    expect(units("Bending", "B5-23")).toBe(units("Pressing", "MB Press"));
  });
});
