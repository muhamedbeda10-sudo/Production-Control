// The week's summary (#530, the weekly part of #118): per line TR / LV / MB, what the plan asked and what was made in the
// factory week (Saturday to Friday), the Delayed MOs with their typed reasons, and the machine stops that cost the most.
// It adds no figure of its own: the line's plan to date, its Delayed MOs and their notes are the Management report's
// (lib/tracking/managementReport.ts, the engine's run of a day), the week's units are two of those runs' whole units
// apart, TR's week is the weekly sheet's own promise and coverage (lib/tracking/engineWeekly.ts), the stops' ranking is
// lib/domain/downtime.ts'. Pure: the server (lib/server/weekSummary.ts) hands it the runs read.
import { addDaysISO, weekStartISO } from "@/lib/domain/dateSlicer";
import { formatDayShort, formatFigure, formatPercent, formatQty } from "@/lib/domain/format";
import type { LaserUse } from "@/lib/domain/laserTimes";
import type { PlateNeed } from "@/lib/domain/plateNeed";
import { LINE_LABEL, PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import { TREND_WEEKS, type DowntimeCause, type MachineStopRank, type MachineTrend } from "@/lib/domain/downtime";
import type { MgmtReport } from "./managementReport";

/** The factory week a day is in (Saturday to Friday), cut at `today` while it runs. */
export function summaryWeek(dayISO: string, todayISO: string): { from: string; to: string } {
  const from = weekStartISO(dayISO), end = addDaysISO(from, 6);
  return { from, to: end < todayISO ? end : todayISO };
}

/** The windows the week's machine stops are set against (#532): the week, then the TREND_WEEKS whole factory weeks
 *  before it, newest first; `cut` = the week is still running (its Friday is not over). */
export function trendWeeks(from: string, to: string, todayISO: string): { windows: { from: string; to: string }[]; cut: boolean } {
  const before = Array.from({ length: TREND_WEEKS }, (_, i) => summaryWeek(addDaysISO(from, -7 * (i + 1)), todayISO));
  return { windows: [{ from, to }, ...before], cut: addDaysISO(from, 6) >= todayISO };
}

/** The recorded days the week's figures stand on (`days` ISO, newest first): the last one in the week (none: no paper in
 *  it) and the last one before it, the units counted from. */
export function weekDays(days: readonly string[], from: string, to: string): { end: string | null; before: string | null } {
  return { end: days.find((d) => d >= from && d <= to) ?? null, before: days.find((d) => d < from) ?? null };
}

/** TR's weekly sheet as the week's: the sheet in force on its last day, when some of its days fall in the week. */
export function sheetOfWeek(w: { planNo: number | null; req: number; covered: number; days: readonly { iso: string }[] } | null, from: string, to: string): WeekLine["sheet"] {
  return w?.planNo != null && w.days.some((d) => d.iso >= from && d.iso <= to) ? { planNo: w.planNo, req: w.req, covered: w.covered } : null;
}

/** A Delayed MO as the summary lists it. */
export interface WeekDelayed { mo: string; product: string; due: string | null; remaining: number; reason: string; action: string }

export interface WeekLine {
  line: ProductLine;
  /** The line has no plan quantity at all. */
  none: boolean;
  /** Its plan to date (every MO of its plans): planned, done, remaining, achievement (the Dashboard's). */
  planned: number; done: number; remaining: number; achievement: number | null;
  /** Whole units finished in the week (null when no day before the week is recorded to count from; below 0 when the
   *  done to date fell: a paper voided, an order cancelled or a count recorded in the week). */
  madeInWeek: number | null;
  /** TR: the weekly sheet of the week: its number, the pieces it promised and those whose last stage is done to date. */
  sheet: { planNo: number; req: number; covered: number } | null;
  delayed: WeekDelayed[];
  /** The Delayed MOs' typed reasons, most first ("No note" for those with none). */
  reasons: { reason: string; mos: number }[];
}

export interface WeekSummary {
  from: string; to: string;
  /** The recorded day the figures stand on (the last one in the week), and the one before the week the units count from. */
  asOf: string | null; countedFrom: string | null;
  lines: WeekLine[];
  /** The unplanned stops of the week by cause (most hours first) and the machines that lost the most; against the weeks
   *  before (#532): the machine that stopped most with its usual week, those whose stops grow week on week; null when not
   *  read. */
  stops: {
    hours: number; causes: Pick<DowntimeCause, "code" | "label" | "hours" | "stops">[]; machines: MachineStopRank[];
    /** `cut`: the week is still running (its top is the week so far; nothing is called growing). */
    trend?: { top: MachineTrend | null; growing: MachineTrend[]; cut: boolean };
  } | null;
}

const NO_NOTE = "No note";
/** The reasons a line's Delayed MOs carry, most first. */
function reasonsOf(delayed: readonly WeekDelayed[]): WeekLine["reasons"] {
  const n = new Map<string, number>();
  for (const d of delayed) { const r = d.reason || NO_NOTE; n.set(r, (n.get(r) ?? 0) + 1); }
  return [...n].map(([reason, mos]) => ({ reason, mos })).sort((a, b) => b.mos - a.mos || a.reason.localeCompare(b.reason));
}

/** The summary of a week from the Management report of its last recorded day (`end`), the one of the day before the
 *  week (`before`, null when none is recorded), TR's weekly sheet of the week and the week's stops. */
export function weekSummaryOf(a: {
  from: string; to: string; asOf: string | null; countedFrom: string | null; end: MgmtReport; before: MgmtReport | null;
  sheet: WeekLine["sheet"]; stops: WeekSummary["stops"];
}): WeekSummary {
  const doneBefore = new Map(a.before?.lines.map((l) => [l.summary.line, l.summary.done]) ?? []);
  return {
    from: a.from, to: a.to, asOf: a.asOf, countedFrom: a.countedFrom, stops: a.stops,
    lines: a.end.lines.map(({ summary: s, rows }): WeekLine => {
      const delayed = rows.filter((r) => r.status === "Delayed").map((r) => ({ mo: r.mo || r.soi, product: r.product, due: r.due, remaining: r.remaining, reason: r.reason, action: r.action }));
      const before = doneBefore.get(s.line);
      return {
        line: s.line, none: s.none, planned: s.planned, done: s.done, remaining: s.remaining, achievement: s.achievement,
        madeInWeek: before === undefined ? null : s.done - before,
        sheet: s.line === "TR" ? a.sheet : null, delayed, reasons: reasonsOf(delayed),
      };
    }),
  };
}

const share = (part: number, whole: number) => formatPercent(whole > 0 ? part / whole : null);

/** The summary in words for the lines a person sees (the Saturday inbox report). */
export function weekSummaryMarkdown(s: WeekSummary, lines: readonly ProductLine[] = PRODUCT_LINES): string {
  const out: string[] = [`**Week ${formatDayShort(s.from)} – ${formatDayShort(s.to)}**${s.asOf ? ` · papers to ${formatDayShort(s.asOf)}` : " · no paper recorded in the week"}`];
  if (!s.lines.length) out.push("", "No paper is recorded in the app up to this week.");
  for (const l of s.lines.filter((x) => lines.includes(x.line))) {
    out.push("", `**${LINE_LABEL[l.line]}**`);
    if (l.none) { out.push("- No plan quantity."); continue; }
    if (l.sheet) out.push(`- Weekly sheet W${l.sheet.planNo}: ${formatQty(l.sheet.covered)} of ${formatQty(l.sheet.req)} pieces done to date (${share(l.sheet.covered, l.sheet.req)}).`);
    out.push(`- Made this week: ${l.madeInWeek === null ? "not known (no day before the week is recorded)" : l.madeInWeek < 0 ? `the done to date fell by ${formatQty(-l.madeInWeek)} units (a paper voided, an order cancelled or a count): check the Log` : `${formatQty(l.madeInWeek)} units`}.`);
    out.push(`- Plan to date: ${formatQty(l.done)} of ${formatQty(l.planned)} units (${l.achievement === null ? "—" : formatPercent(l.achievement)}), ${formatQty(l.remaining)} left.`);
    if (!l.delayed.length) { out.push("- No Delayed MO."); continue; }
    out.push(`- Delayed MOs: ${l.delayed.length} · ${l.reasons.map((r) => `${r.reason} ${r.mos}`).join(" · ")}`);
    for (const d of l.delayed.slice(0, 5)) out.push(`  - ${d.mo}${d.product ? ` ${d.product}` : ""}: ${formatQty(d.remaining)} left${d.due ? `, due ${formatDayShort(d.due)}` : ""}${d.reason ? ` · ${d.reason}` : ""}`);
    if (l.delayed.length > 5) out.push(`  - and ${l.delayed.length - 5} more on the Management report.`);
  }
  if (s.stops) {
    out.push("", "**Machine stops**");
    if (!s.stops.causes.length) out.push("- No unplanned stop recorded.");
    else {
      out.push(`- ${formatQty(s.stops.hours)} machine-hours lost: ${s.stops.causes.slice(0, 3).map((c) => `${c.label} ${formatQty(c.hours)} h`).join(" · ")}`);
      // the most stopped (stopsByMachine's first) against its own usual week (#532)
      const t = s.stops.trend, top = t?.top;
      const usual = top && [t.cut && "so far this week", top.usualWeeks ? `usual ${formatQty(top.usual)} h a week over ${top.usualWeeks} of the ${TREND_WEEKS} weeks before` : `usual none in the ${TREND_WEEKS} weeks before`].filter(Boolean).join("; ");
      if (s.stops.machines.length) out.push(`- Most stopped: ${s.stops.machines.slice(0, 3).map((m, i) => `${m.machine} ${formatQty(m.hours)} h${i === 0 && usual ? ` (${usual})` : ""}`).join(" · ")}`);
    }
    for (const g of s.stops.trend?.growing ?? []) out.push(`- ${g.machine}'s stops grow week on week: ${[...g.before.slice(-2), g.hours].map((h) => `${formatQty(h)} h`).join(" → ")}.`);
  }
  return out.join("\n");
}

/** A laser's use over the week so far (lib/domain/laserTimes.ts laserUse), as the Thursday report names it. */
export interface WeekLaser { code: string; name: string; use: LaserUse | null }

/** The Thursday report's second half (#628 phase 5): each TR laser's availability and utilisation this week so far, and
 *  the plate the cutting plans still need from today on (lib/domain/plateNeed.ts), its 8 heaviest rows. Either part
 *  null = not for this person or not read. */
export function weekAheadMarkdown(lasers: readonly WeekLaser[] | string | null, plate: PlateNeed | string | null): string {
  const out: string[] = [];
  if (lasers) {
    out.push("", "**Lasers this week (transformers)**");
    if (typeof lasers === "string") out.push(`- ${lasers}`);
    else if (!lasers.length) out.push("- No laser with laser parameters.");
    for (const l of typeof lasers === "string" ? [] : lasers) {
      out.push(l.use
        ? `- ${l.name} (${l.code}): availability ${formatPercent(l.use.availability)}, utilisation ${formatPercent(l.use.utilisation)} over ${l.use.days} usable day${l.use.days === 1 ? "" : "s"}.`
        : `- ${l.name} (${l.code}): no usable day this week (a shift with no attendance paper, or nothing timed).`);
    }
  }
  if (plate !== null) {
    out.push("", "**Plate the cutting plans still need (transformers)**");
    if (typeof plate === "string") out.push(`- ${plate}`);
    else {
      out.push(`- ${formatQty(plate.sheets)} sheets, ${formatQty(Math.round(plate.kg))} kg${plate.unread ? ` (incomplete: ${plate.unread} rows with no sheets figure)` : ""}.`);
      for (const r of [...plate.rows].sort((a, b) => (b.kg ?? 0) - (a.kg ?? 0)).slice(0, 8)) out.push(`  - ${r.material} ${formatFigure(r.thkMm, 1)} mm ${r.size}: ${formatQty(r.sheets)} sheets${r.kg === null ? "" : `, ${formatQty(Math.round(r.kg))} kg`}`);
      if (plate.rows.length > 8) out.push(`  - and ${plate.rows.length - 8} more (get_material_need).`);
    }
  }
  return out.join("\n");
}
