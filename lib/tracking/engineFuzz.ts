// H5: inputs shaken at random (seeded, so every run is the same) to drive the engine through branches the recorded days
// never reach: MO / BoM pins, Parts #, typos, '-' and 'OSP' cells, dropped plan rows, moved dates and shifts. The
// refactored engine must give exactly what the frozen reference gives on every one of them (scripts/tracking-engine-fuzz.ts
// runs many, lib/tracking/engineFuzz.test.ts a few on every test run).
import { ENG, type Cell, type TrackInputs } from "./engine";
import { ADDED_KEYS, DROPPED_KEYS, comparedOutput } from "./numberLock";
import { CALC_COLS, LOG_COLS as L, MTR_COLS, WEEKLY_COLS } from "./engine/inputs/tables";
import { SHIFTS } from "./days";

/** A small deterministic random source (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clone = <T>(v: T): T => structuredClone(v);

/** One shaken copy of the inputs, and the report days + shifts to run it on. */
export function shake(base: TrackInputs, seed: number): { inp: TrackInputs; runs: { rd: number; shift: string }[] } {
  const r = rng(seed), inp = clone(base);
  const pick = <T>(a: readonly T[]): T => a[Math.floor(r() * a.length)];
  const days = [...new Set(inp.log.map((x) => x[L.date]).filter((d): d is number => typeof d === "number" && d > 0))].sort((a, b) => a - b);
  const plans = (["TX", "MB", "LV"] as const).flatMap((t) => inp.plans[t].slice(3).map((row) => ({ t, row })));
  const P = ENG.PLAN;
  const mos = plans.map((p) => p.row[P[p.t].mo]).filter((v) => typeof v === "string" && v !== "");
  const txBoms = inp.plans.TX.slice(3).map((row) => row[P.TX.bom]).filter((v) => typeof v === "string" && v !== "");
  const fgs = plans.map((p) => p.row[P[p.t].fg]).filter((v) => v !== "" && v !== undefined);
  const set = (row: Cell[], i: number, v: Cell) => { while (row.length <= i) row.push(""); row[i] = v; };

  // the Log: the body of every case
  for (const row of inp.log) {
    const x = r();
    if (x < 0.04) set(row, L.qty, 0);
    else if (x < 0.1) { const q = row[L.qty]; set(row, L.qty, typeof q === "number" ? Math.max(1, Math.round(q * (0.3 + r() * 2))) : 5); }
    else if (x < 0.13) set(row, L.date, pick(days));
    else if (x < 0.16) set(row, L.shift, row[L.shift] === "Day" ? "Night" : "Day");
    else if (x < 0.22) set(row, L.mo, pick(mos));
    else if (x < 0.25) set(row, L.mo, "PF01/MO/99999");
    else if (x < 0.29) set(row, L.bom, pick(txBoms));
    else if (x < 0.31) set(row, L.bom, String(pick(txBoms)).slice(0, -1) + "9");
    else if (x < 0.35) set(row, L.partsNo, pick(["1", "1-3", "2, 4", "1;2;3", "5-9", "x", "1-50", "3"]));
    else if (x < 0.37) set(row, L.fg, "");
    else if (x < 0.39) set(row, L.fg, pick(fgs));
    else if (x < 0.4) set(row, L.stage, pick(["Pressing", "Stud Welding", "Grinding", "Shot Blasting", "Delivery", "Spot Welding"]));
    else if (x < 0.41) set(row, L.qty, "abc");
  }
  // a few extra rows on the days recorded
  for (let k = 0; k < 40; k++) inp.log.push([...pick(inp.log)]);
  if (r() < 0.5) inp.log = inp.log.filter(() => r() > 0.15);

  // the plans: '-' / 'OSP' cells, dropped and blank-keyed rows, quantities
  for (const t of ["TX", "MB", "LV"] as const) {
    const rows = inp.plans[t];
    for (let i = 3; i < rows.length; i++) {
      const row = rows[i], x = r();
      if (x < 0.05 && row.length > 25) set(row, 20 + Math.floor(r() * 30), pick(["-", "OSP", 0, 5, ""]));
      else if (x < 0.08) set(row, P[t].qty, Math.round(r() * 60));
      else if (x < 0.09) rows[i] = row.map(() => "");
      else if (x < 0.1) set(row, P[t].key, "");
      else if (x < 0.11 && t !== "TX") set(row, 1, pick(["WEEK 2", "Nov-2026", "", "Jan-2027"]));
    }
  }
  // MTR: moved dates, MSN typos
  for (const row of inp.mtr) {
    const x = r();
    if (x < 0.01) set(row, MTR_COLS.date, pick(days));
    else if (x < 0.015) set(row, MTR_COLS.msn, String(row[MTR_COLS.msn] ?? "") + "X");
    else if (x < 0.02) set(row, MTR_COLS.msn, "");
  }
  // weekly sheets: moved oven days
  for (const row of inp.weekly) { const day = row[WEEKLY_COLS.day]; if (r() < 0.03 && typeof day === "number") set(row, WEEKLY_COLS.day, day + Math.round((r() - 0.5) * 10)); }

  const shifts = SHIFTS.map((s) => s.engine);
  const runs = [0, 1].map(() => ({ rd: pick(days), shift: pick(shifts) }));
  // Calc: short rows (stage / part / opening missing, not blank) and blank stage cells
  for (let i = 0; i < inp.calc.length; i++) {
    const x = r();
    if (x < 0.01) inp.calc[i] = inp.calc[i].slice(0, pick([CALC_COLS.planCol + 1, CALC_COLS.stage, CALC_COLS.part, CALC_COLS.opening]));
    else if (x < 0.015) set(inp.calc[i], CALC_COLS.stage, "");
  }
  return { inp, runs };
}

export type Engine = { computeAll(inp: TrackInputs): Record<string, unknown> };

/**
 * The result keys where two engines differ on one shaken case, a key only one gives included (each engine gets its own
 * copy of the inputs); a key only `a` gives is fine when it is one of the DROPPED_KEYS, one only `b` gives when it is one
 * of the ADDED_KEYS.
 */
export function differs(a: Engine, b: Engine, inp: TrackInputs, run: { rd: number; shift: string }, same: (x: unknown, y: unknown) => boolean): string[] {
  const go = (e: Engine): Record<string, unknown> => { try { return e.computeAll({ ...clone(inp), ...run }); } catch (err) { return { thrown: String(err) }; } };
  const x = comparedOutput(go(a)), y = comparedOutput(go(b));
  return [...new Set([...Object.keys(x), ...Object.keys(y)])]
    .filter((k) => !(DROPPED_KEYS.includes(k) && !(k in y)) && !(ADDED_KEYS.includes(k) && !(k in x)) && (!(k in x) || !(k in y) || !same(x[k], y[k])));
}

