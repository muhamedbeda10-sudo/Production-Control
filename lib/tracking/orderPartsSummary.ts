// The Parts window's head figures (#390), from an MO's block as the engine gave it. Pure and loaded by the browser: it
// imports engine types only (tests/guards/architecture.test.ts, engine-run-in-client-bundle).
import type { OrderParts } from "./engine/types";
import { stageWaits, type StageWait } from "@/lib/domain/rules/stageWaits";
import { RECORD_STAGES } from "@/lib/domain/rules/routing";

/** Whole totals of a block for the window's head: parts recorded by Parts # still to make, and the parts holding the next
 *  unit back, over every component and stage; and the whole units not through their last stage yet, the component
 *  furthest behind (#1156: what a block with no part lines heads with). */
export function partsSummary(o: OrderParts): { partLines: number; left: number; missing: number; unitsLeft: number } {
  let partLines = 0, left = 0, missing = 0, unitsLeft = 0;
  for (const c of o.components) {
    const last = c.stages[c.stages.length - 1];
    if (last) unitsLeft = Math.max(unitsLeft, Math.max(last.left, 0));
    for (const s of c.stages) for (const p of s.parts) { partLines++; left += Math.max(p.left, 0); if (p.missing) missing++; }
  }
  return { partLines, left, missing, unitsLeft };
}

export type PartsState = "done" | "missing" | "started" | "idle";
/** A stage's or a part's state in the window: done when nothing is left, missing when it holds the next unit back, else
 *  started once anything is done. */
export function partsState(x: { left: number; done: number; missing?: boolean }): PartsState {
  return x.left <= 0 ? "done" : x.missing ? "missing" : x.done > 0 ? "started" : "idle";
}

/** One cell of Trace's Progress grid: a stage's whole units (a component's) or pieces (a part's). */
export interface GridCell { plan: number; done: number; left: number }
/** A part's row of the grid: its pieces at each stage that lists it, and the pieces short for the next unit there. */
export interface GridPart { no: number | null; name: string; perUnit: number; key: boolean; cells: Record<string, GridCell & { next: number | null; missing: boolean }> }
/** A component's row of the grid (#1172): its units at each of its stages, the units done at every stage already folded
 *  in (`allDone` alone when it has no open stage), its first open stage's wait and its state; its parts under it. */
export interface GridRow {
  component: string; cells: Record<string, GridCell>; allDone: GridCell | null;
  wait: StageWait; state: PartsState; left: number; parts: GridPart[];
}

/** A block as Trace's Progress grid (#1172, Beda 17-12: one table, a row per component, a column per stage): the stage
 *  columns in route order, each component's
 *  stage figures with its "All stages done" units (MOs that finished it) added to every stage it has, and its parts by
 *  stage, the finished MOs' pieces added the same way. The figures are the block's own (the engine's); this only lays them out. */
export function progressGrid(o: OrderParts): { stages: string[]; rows: GridRow[] } {
  // the stage words in route order (RECORD_STAGES); a word it does not know after them, as first met
  const seen = [...new Set(o.components.flatMap((c) => c.stages.map((s) => s.stage).filter(Boolean)))];
  const rank = (s: string) => { const k = RECORD_STAGES.findIndex((r) => r.toLowerCase() === s.toLowerCase()); return k < 0 ? RECORD_STAGES.length + seen.indexOf(s) : k; };
  const stages = seen.sort((a, b) => rank(a) - rank(b));
  const rows = o.components.map((c): GridRow => {
    const open = c.stages.filter((s) => s.stage);
    const all = c.stages.find((s) => !s.stage);
    const plus = { plan: all?.plan ?? 0, done: all?.done ?? 0 };
    const cells: Record<string, GridCell> = {};
    for (const s of open) cells[s.stage] = { plan: s.plan + plus.plan, done: s.done + plus.done, left: Math.max(s.left, 0) };
    const parts = new Map<string, GridPart>();
    for (const s of open) for (const p of s.parts) {
      const k = `${p.no ?? p.name}|${p.perUnit}`;
      const got = parts.get(k) ?? { no: p.no, name: p.name, perUnit: p.perUnit, key: p.key, cells: {} };
      got.cells[s.stage] = { plan: p.needed, done: p.done, left: Math.max(p.left, 0), next: p.next, missing: p.missing };
      parts.set(k, got);
    }
    // the parts of the MOs that finished the component at every stage, added to each stage that lists the part, as the
    // units are added to the component's cells (#1195)
    const listing = open.filter((s) => s.parts.length).map((s) => s.stage);
    for (const p of all?.parts ?? []) {
      const k = `${p.no ?? p.name}|${p.perUnit}`;
      let got = parts.get(k);
      if (!got) { // a part only the finished MOs' maps have: a row of its own at each stage that lists parts
        parts.set(k, got = { no: p.no, name: p.name, perUnit: p.perUnit, key: p.key, cells: {} });
        for (const st of listing) got.cells[st] = { plan: 0, done: 0, left: 0, next: null, missing: false };
      }
      for (const c of Object.values(got.cells)) { c.plan += p.needed; c.done += p.done; }
    }
    const waits = stageWaits(c.stages);
    const wait = waits.find((w) => w.kind !== "done") ?? { kind: "done" as const };
    const left = open.length ? Math.max(...open.map((s) => Math.max(s.left, 0))) : 0;
    const done = open.some((s) => s.done > 0) || plus.done > 0;
    const missing = open.some((s) => s.parts.some((p) => p.missing));
    return {
      component: c.component, cells, allDone: open.length ? null : all ? { plan: all.plan, done: all.done, left: 0 } : null,
      wait, left, parts: [...parts.values()],
      state: partsState({ left, done: done ? 1 : 0, missing }),
    };
  });
  return { stages, rows };
}
