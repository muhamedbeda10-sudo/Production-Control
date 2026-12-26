// The work that stopped (#523, ADR 0063, ideas list item 6): an order started and not finished on which no paper
// was placed on the last recorded days, with the stage it waits at, per line. Read off the Plan Tracker's run (its rows,
// the Log and where the engine placed each paper), never worked out again here. Pure.
import { isoOf } from "@/lib/domain/dates";
import { formatDayShort } from "@/lib/domain/format";
import { ITEM_NAME, finishDeptOf, type Item } from "@/lib/domain/constants";
import { DEPT_LABELS } from "@/lib/domain/terms";
import { orderHref } from "@/lib/domain/links";
import { boxLineOf } from "@/lib/domain/lv";
import { PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import { lvBottleneck, rowBottleneck, type MakeStage } from "@/lib/domain/trackerView";
import { logLines, moKey, type Cell, type LogCheck } from "./engine";
import { lineOfLog } from "./recordingLog";
import { emptyByLine, lineTables, type ByLine } from "./watchList";
import type { LvTrackerRow, MasterTrackerRow } from "./trackerRows";

/** No paper placed on an order on this many of the last recorded days = it stopped (Beda 12-12: the morning list). */
export const STUCK_PAPER_DAYS = 2;

/** One order that stopped, as the tool and the morning alert show it. */
export interface StuckOrder {
  line: ProductLine;
  mo: string;
  bom: string;
  required: number;
  complete: number;
  remaining: number;
  /** The last day a paper was placed on it (ISO), null when none was. */
  lastPaper: string | null;
  /** Where it waits: the first making stage not done ("Tank · Welding", "Bending"), or why it is held. */
  waitsAt: string;
  onHold: boolean;
  href: string;
}

export interface StuckWork {
  /** Each line's recorded days it was judged on (ISO, newest first). */
  paperDays: Record<ProductLine, string[]>;
  byLine: ByLine<StuckOrder>;
}

/** A TR making stage in the screens' words (lib/domain/terms.ts): the finish is painting, or shot blast for a component
 *  that is not painted (the core). */
const stageWord = (item: Item, stage: MakeStage) => DEPT_LABELS[stage === "Finish" ? finishDeptOf(item) : stage];

/** What the Log says of the papers, as the engine placed them (valid rows only, none after `today`): the last day a paper
 *  was placed on each MO (lower case), and each line's recorded days (newest first): a line's own papers, so a shop
 *  whose papers are not keyed in yet never makes the other line's orders look stopped. */
export function papersByMo(log: readonly (readonly Cell[])[], checks: readonly LogCheck[], today: number): { last: Map<string, number>; first: Map<string, number>; days: Record<ProductLine, number[]> } {
  const last = new Map<string, number>(), first = new Map<string, number>();
  const days: Record<ProductLine, Set<number>> = { TR: new Set(), LV: new Set(), MB: new Set() };
  logLines(log as Cell[][]).forEach((r, at) => {
    const ck = checks[at], day = typeof r.date === "number" ? Math.floor(r.date) : null;
    if (day === null || day > today || !ck?.check.startsWith("✓") || ck.placements.length === 0) return;
    days[lineOfLog(log[at], ck.line)].add(day); // the Log page's line of a row
    for (const p of ck.placements) for (const mo of p.mos) {
      const k = moKey(mo);
      if (day > (last.get(k) ?? -Infinity)) last.set(k, day);
      if (day < (first.get(k) ?? Infinity)) first.set(k, day);
    }
  });
  const newestFirst = (l: ProductLine) => [...days[l]].sort((a, b) => b - a);
  return { last, first, days: { TR: newestFirst("TR"), LV: newestFirst("LV"), MB: newestFirst("MB") } };
}

/**
 * The orders that stopped: open, started, something left, and no paper placed on them on their line's last
 * STUCK_PAPER_DAYS recorded days (a day off has no papers, so it never makes an order look stopped). An order on hold is
 * listed as held. An order not started is not here (it is waiting for its turn, not stopped). `today` = the factory day
 * (serial): a paper dated after it is a typo, not a recorded day.
 */
export function stuckWorkOf(run: { tr: readonly MasterTrackerRow[]; lv: readonly LvTrackerRow[]; log: readonly (readonly Cell[])[]; checks: readonly LogCheck[] }, today: number): StuckWork {
  const byLine = emptyByLine<StuckOrder>();
  const { last, days } = papersByMo(run.log, run.checks, today);
  const since: Record<ProductLine, number | undefined> = { TR: days.TR[STUCK_PAPER_DAYS - 1], LV: days.LV[STUCK_PAPER_DAYS - 1], MB: days.MB[STUCK_PAPER_DAYS - 1] };
  const push = (line: ProductLine, r: { mo: string; bom: string; complete: number; remaining: number; status: string; hold: { onHold: boolean; holdNote: string | null } }, required: number, at: string | null) => {
    const from = since[line];
    if (from === undefined || at === null || r.status === "closed" || r.remaining <= 0) return;
    // a meter box row can hold several MOs ("A + B", split as the engine splits it): its last paper is the latest on any
    const lp = r.mo.split(/\s*\+\s*/).reduce<number | null>((m, mo) => { const d = last.get(moKey(mo)); return d !== undefined && (m === null || d > m) ? d : m; }, null);
    if (lp !== null && lp >= from) return;
    byLine[line].push({
      line, mo: r.mo, bom: r.bom, required, complete: r.complete, remaining: r.remaining, lastPaper: lp === null ? null : isoOf(lp),
      waitsAt: r.hold.onHold ? `On hold at ${at}${r.hold.holdNote ? `: ${r.hold.holdNote}` : ""}` : at, onHold: r.hold.onHold, href: orderHref({ mo: r.mo, line }),
    });
  };
  for (const r of run.tr) {
    const b = rowBottleneck(r.required, r.items);
    push("TR", r, r.required, b ? `${ITEM_NAME[b.item]} · ${stageWord(b.item, b.stage)}` : null);
  }
  for (const r of run.lv) push(boxLineOf(r.family), r, r.state.required, lvBottleneck(r.state));
  for (const l of PRODUCT_LINES) byLine[l].sort((a, b) => Number(a.onHold) - Number(b.onHold) || (a.lastPaper ?? "").localeCompare(b.lastPaper ?? "") || a.mo.localeCompare(b.mo));
  const judged = (l: ProductLine) => days[l].slice(0, STUCK_PAPER_DAYS).map(isoOf);
  return { paperDays: { TR: judged("TR"), LV: judged("LV"), MB: judged("MB") }, byLine };
}

/** The morning alert's words (Markdown): one table per line, each MO a link to the Plan Tracker. */
export const stuckWorkMarkdown = (s: StuckWork, lines: readonly ProductLine[]): string => lineTables(s.byLine, lines, {
  intro: `No paper was placed on these orders on their line's last ${STUCK_PAPER_DAYS} recorded days, though they are started and not finished.`,
  heading: (l) => `**${l}** (papers of ${s.paperDays[l].map((d) => formatDayShort(d)).join(", ")})`,
  header: ["MO", "Waits at", "Last paper", "Left"],
  row: (o) => [`[${o.mo}](${o.href})`, o.waitsAt, o.lastPaper ? formatDayShort(o.lastPaper) : "none in the app", `${o.remaining} of ${o.required}`],
});

// ---------- WIP aging (#628 phase 5): how long the started work has been open ----------

/** One open order the papers have started, and how long since its first paper. */
export interface WipOrder { line: ProductLine; mo: string; bom: string; required: number; complete: number; remaining: number; firstPaper: string; ageDays: number; href: string }
export interface WipAging { asOf: string; byLine: ByLine<WipOrder> }

/** The first paper of an order, one of several numbers too ("A + B"): the earliest of theirs; null = none. `first` is papersByMo's. */
export const firstPaperOf = (first: ReadonlyMap<string, number>, mo: string): number | null =>
  mo.split(/\s*\+\s*/).reduce<number | null>((m, x) => { const d = first.get(moKey(x)); return d !== undefined && (m === null || d < m) ? d : m; }, null);

/** The first papers of every order of a line, the finished ones too. */
export function firstPapersOf(run: { tr: readonly Pick<MasterTrackerRow, "mo">[]; lv: readonly Pick<LvTrackerRow, "mo" | "family">[]; log: readonly (readonly Cell[])[]; checks: readonly LogCheck[] }, line: ProductLine, today: number): { mo: string; firstPaper: string }[] {
  const { first } = papersByMo(run.log, run.checks, today), rows = line === "TR" ? run.tr : run.lv.filter((r) => boxLineOf(r.family) === line);
  return rows.flatMap(({ mo }) => { const fp = firstPaperOf(first, mo); return fp === null ? [] : [{ mo, firstPaper: isoOf(fp) }]; });
}

/** The work in progress per line, oldest first: open orders with something left on which a paper was placed (the first
 *  day the app has one: work from before the app counts from its first paper here). Age = calendar days to `today`. */
export function wipAgingOf(run: { tr: readonly MasterTrackerRow[]; lv: readonly LvTrackerRow[]; log: readonly (readonly Cell[])[]; checks: readonly LogCheck[] }, today: number): WipAging {
  const byLine = emptyByLine<WipOrder>();
  const { first } = papersByMo(run.log, run.checks, today);
  const push = (line: ProductLine, r: { mo: string; bom: string; complete: number; remaining: number; status: string }, required: number) => {
    if (r.status === "closed" || r.remaining <= 0) return;
    const fp = firstPaperOf(first, r.mo);
    if (fp === null) return;
    byLine[line].push({ line, mo: r.mo, bom: r.bom, required, complete: r.complete, remaining: r.remaining, firstPaper: isoOf(fp), ageDays: today - fp, href: orderHref({ mo: r.mo, line }) });
  };
  for (const r of run.tr) push("TR", r, r.required);
  for (const r of run.lv) push(boxLineOf(r.family), r, r.state.required);
  for (const l of PRODUCT_LINES) byLine[l].sort((a, b) => b.ageDays - a.ageDays || a.mo.localeCompare(b.mo));
  return { asOf: isoOf(today), byLine };
}

/** A line's WIP in two figures: how many started orders are open, and the oldest one's age (days); null age = none. */
export const wipSummary = (w: WipAging, line: ProductLine): { open: number; oldestDays: number | null } =>
  ({ open: w.byLine[line].length, oldestDays: w.byLine[line][0]?.ageDays ?? null });
