import "server-only";
import { boardGroups, orderBoardOf, type BoardRow, type HeldAt } from "@/lib/domain/orderBoard";
import type { ProductLine } from "@/lib/domain/lines";
import { rowsOfLine } from "@/lib/domain/lv";
import { projectsOfMos, type CutProject } from "@/lib/tracking/cutPrograms";
import { finishWords, inAreaWords, needRows, paintedWords, type NeedRow } from "@/lib/tracking/orderNeeds";
import { progressGrid } from "@/lib/tracking/orderPartsSummary";
import { closedRowsOf, getClosingWaits } from "./closeout";
import { duesOf } from "./orderBoard";
import { engineBomParts, engineOrderParts, engineTracker } from "./tracking";

// One order's page (#1256): the order (or every order of a BoM) as the Orders page reads it, what finishes it and its
// handover, all of the same run of the engine.

export interface OneOrder {
  /** The orders: one for an MO, every one on the plan for a BoM. */
  rows: BoardRow[];
  /** The open orders waiting where this one waits, for the list beside it; none for a closed order or a BoM. */
  group: { key: HeldAt; label: string; rows: BoardRow[] } | null;
  needs: NeedRow[]; finish: { title: string; sub: string };
  /** Bought outside and not counted in the unit. */
  outside: { name: string; done: number; plan: number }[];
  /** The panel projects of these orders that count by their cutting programs (ADR 0150). */
  programs: CutProject[];
  /** The last day the run counts to: past the day on screen when the MTR runs ahead of the papers. */
  countedTo: string | null;
  handover: { painted: string; inArea: string; sets: number | null; waiting: number; /** Its rows on the closing log, cancelled ones aside. */ closed: { rows: number; done: number } };
}

export async function oneOrder(line: ProductLine, of: { mo?: string; bom?: string }, day: string): Promise<OneOrder | null> {
  const run = await engineTracker(day);
  if (!run) return null;
  const all = orderBoardOf(line, day, { tr: line === "TR" ? run.tr : [], lv: line === "TR" ? [] : rowsOfLine(run.lv, line) }, duesOf(run, line));
  const want = (of.mo ?? of.bom ?? "").trim().toUpperCase();
  const rows = all.rows.filter((r) => (of.mo ? r.mo : r.bom).toUpperCase() === want);
  if (!rows.length) return null;
  const [parts, waits, closed] = await Promise.all([of.mo ? engineOrderParts(line, rows[0].mo, day) : engineBomParts(line, rows[0].bom, day), getClosingWaits().catch(() => []), closedRowsOf(rows.map((r) => r.mo))]);
  const block = !parts ? null : "total" in parts ? parts.total : parts.blocks.at(-1) ?? null;
  const needs = needRows(all, rows.map((r) => r.cells), block ? progressGrid(block).rows : []);
  const delivered = needs.flatMap((r) => { const s = r.stages.find((x) => x.stage === "Delivered"); return s ? [s.done] : []; });
  const mos = new Set(rows.map((r) => r.mo.toUpperCase()));
  const one = of.mo ? rows[0] : null, open = all.rows.filter((r) => r.held !== "closed");
  const group = one && one.held !== "closed" ? boardGroups(open, "held").find((g) => g.key === one.held) : undefined;
  return {
    rows, group: group ? { key: group.key as HeldAt, label: group.label, rows: group.rows } : null,
    needs, finish: finishWords(needs, one ? "order" : "BoM"), countedTo: run.countedTo,
    outside: (block?.outside ?? []).map((x) => ({ name: x.component, done: x.done, plan: x.plan })),
    programs: projectsOfMos(run.programs, rows.map((r) => r.mo)),
    handover: { painted: paintedWords(needs), inArea: inAreaWords(needs), sets: delivered.length ? Math.min(...delivered) : null, waiting: waits.filter((w) => mos.has(w.mo.toUpperCase()) && w.waiting > 0).reduce((n, w) => n + w.waiting, 0), closed },
  };
}
