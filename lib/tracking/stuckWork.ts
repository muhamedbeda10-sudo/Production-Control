// The work that stopped (#523, ADR 0063, ideas list item 6): an order started and not finished on which no paper
// was placed on the last recorded days, with the stage it waits at, per line. Read off the Plan Tracker's run (its rows,
// the Log and where the engine placed each paper), never worked out again here. Pure.
import { isoOf } from "@/lib/domain/dates";
import { formatDayShort } from "@/lib/domain/format";
import { ITEM_NAME } from "@/lib/domain/constants";
import { orderHref } from "@/lib/domain/links";
import { boxLineOf } from "@/lib/domain/lv";
import { PRODUCT_LINES, screenLineOf, type ProductLine } from "@/lib/domain/lines";
import { lvBottleneck, rowBottleneck, type MakeStage } from "@/lib/domain/trackerView";
import { cellKey } from "./cells";
import { logLines, type Cell, type LogCheck } from "./engine";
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
  byLine: Record<ProductLine, StuckOrder[]>;
}

const MAKE_WORD: Record<MakeStage, string> = { Cut: "Cutting", Welding: "Welding", ShotBlast: "Shot blasting", Finish: "Painting" };

/** What the Log says of the papers, as the engine placed them (valid rows only, none after `today`): the last day a paper
 *  was placed on each MO (lower case), and each line's recorded days (newest first): a line's own papers, so a shop
 *  whose papers are not keyed in yet never makes the other line's orders look stopped. */
export function papersByMo(log: readonly (readonly Cell[])[], checks: readonly LogCheck[], today: number): { last: Map<string, number>; days: Record<ProductLine, number[]> } {
  const last = new Map<string, number>();
  const days = Object.fromEntries(PRODUCT_LINES.map((l) => [l, new Set<number>()])) as Record<ProductLine, Set<number>>;
  logLines(log as Cell[][]).forEach((r, at) => {
    const ck = checks[at], day = typeof r.date === "number" ? Math.floor(r.date) : null, line = screenLineOf(ck?.line);
    if (day === null || day > today || !ck?.check.startsWith("✓") || !line || ck.placements.length === 0) return;
    days[line].add(day);
    for (const p of ck.placements) for (const mo of p.mos) {
      const k = cellKey(mo);
      if (day > (last.get(k) ?? -Infinity)) last.set(k, day);
    }
  });
  return { last, days: Object.fromEntries(PRODUCT_LINES.map((l) => [l, [...days[l]].sort((a, b) => b - a)])) as Record<ProductLine, number[]> };
}

/**
 * The orders that stopped: open, started, something left, and no paper placed on them on their line's last
 * STUCK_PAPER_DAYS recorded days (a day off has no papers, so it never makes an order look stopped). An order on hold is
 * listed as held. An order not started is not here (it is waiting for its turn, not stopped). `today` = the factory day
 * (serial): a paper dated after it is a typo, not a recorded day.
 */
export function stuckWorkOf(run: { tr: readonly MasterTrackerRow[]; lv: readonly LvTrackerRow[]; log: readonly (readonly Cell[])[]; checks: readonly LogCheck[] }, today: number): StuckWork {
  const byLine = Object.fromEntries(PRODUCT_LINES.map((l) => [l, [] as StuckOrder[]])) as Record<ProductLine, StuckOrder[]>;
  const { last, days } = papersByMo(run.log, run.checks, today);
  const push = (line: ProductLine, r: { mo: string; bom: string; complete: number; remaining: number; status: string; hold: { onHold: boolean; holdNote: string | null } }, required: number, at: string | null) => {
    const since = days[line][STUCK_PAPER_DAYS - 1];
    if (since === undefined || at === null || r.status === "closed" || r.remaining <= 0) return;
    // a meter box row can hold several MOs ("A + B"): its last paper is the latest on any of them
    const lp = r.mo.split("+").reduce<number | null>((m, mo) => { const d = last.get(cellKey(mo)); return d !== undefined && (m === null || d > m) ? d : m; }, null);
    if (lp !== null && lp >= since) return;
    byLine[line].push({
      line, mo: r.mo, bom: r.bom, required, complete: r.complete, remaining: r.remaining, lastPaper: lp === null ? null : isoOf(lp),
      waitsAt: r.hold.onHold ? `On hold at ${at}${r.hold.holdNote ? `: ${r.hold.holdNote}` : ""}` : at, onHold: r.hold.onHold, href: orderHref({ mo: r.mo, line }),
    });
  };
  for (const r of run.tr) {
    const b = rowBottleneck(r.required, r.items);
    push("TR", r, r.required, b ? `${ITEM_NAME[b.item]} · ${MAKE_WORD[b.stage]}` : null);
  }
  for (const r of run.lv) push(boxLineOf(r.family), r, r.state.required, lvBottleneck(r.state));
  for (const l of PRODUCT_LINES) byLine[l].sort((a, b) => Number(a.onHold) - Number(b.onHold) || (a.lastPaper ?? "").localeCompare(b.lastPaper ?? "") || a.mo.localeCompare(b.mo));
  return { paperDays: Object.fromEntries(PRODUCT_LINES.map((l) => [l, days[l].slice(0, STUCK_PAPER_DAYS).map(isoOf)])) as Record<ProductLine, string[]>, byLine };
}

/** How many orders stopped on these lines (all three by default). */
export const stuckCount = (s: StuckWork, lines: readonly ProductLine[] = PRODUCT_LINES) => lines.reduce((n, l) => n + s.byLine[l].length, 0);

/** The morning alert's words (Markdown): one table per line, each MO a link to the Plan Tracker. */
export function stuckWorkMarkdown(s: StuckWork, lines: readonly ProductLine[]): string {
  const parts = [`No paper was placed on these orders on their line's last ${STUCK_PAPER_DAYS} recorded days, though they are started and not finished.`];
  for (const l of lines) {
    if (s.byLine[l].length === 0) continue;
    parts.push(`**${l}** (papers of ${s.paperDays[l].map((d) => formatDayShort(d)).join(", ")})`, "| MO | Waits at | Last paper | Left |", "|---|---|---|---|",
      ...s.byLine[l].map((o) => `| [${o.mo}](${o.href}) | ${o.waitsAt} | ${o.lastPaper ? formatDayShort(o.lastPaper) : "none in the app"} | ${o.remaining} of ${o.required} |`));
  }
  return parts.join("\n");
}
