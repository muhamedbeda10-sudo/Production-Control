import "server-only";
import { machinesHref } from "@/lib/domain/links";
import { PRODUCT_LINES, isProductLine, type ProductLine } from "@/lib/domain/lines";
import { countOn, onLines } from "@/lib/tracking/watchList";
import { STUCK_PAPER_DAYS } from "@/lib/tracking/stuckWork";
import { NOT_SUPPLIED_WATCH, RISK_WATCH, STUCK_WATCH, linesSeen, type Watch } from "@/lib/server/watches";
import { engineWipAging, lastWorkingDayBefore } from "@/lib/server/tracking";
import { notIn, owedPapers } from "@/lib/server/machinePapers";
import { weekSummary } from "@/lib/server/weekSummary";
import { alertsOf } from "@/lib/server/watchAlerts";
import { parseISODate, pastDayOr } from "@/lib/domain/dates";
import { GROW_MIN_H, TREND_WEEKS } from "@/lib/domain/downtime";
import { summaryWeek, weekSummaryMarkdown } from "@/lib/tracking/weekSummary";
import { guarded, json } from "./result";
import type { ReadTool } from "./types";

// What needs watching before it goes wrong (#509, the assistant's ideas list): each read is the engine's own judgement
// (lib/server/watches.ts), listed per line for the person's own Orders page sight; the morning alert sends the same.

interface LineInput { line?: ProductLine }

// the frame every read here shares: one line or all the person sees
const LINE_PROP = { type: "string", enum: [...PRODUCT_LINES], description: "One line; all the person sees when left out." } as const;
/** The line asked: the line, undefined for all, or why it is refused (a sentence that is no line). */
const lineOf = (raw: Record<string, unknown>): string | undefined => (raw.line === undefined ? undefined : isProductLine(raw.line) ? raw.line : "line is TR, LV or MB");
const notOpened = (line?: ProductLine) => (line ? `The ${line} Orders page is not opened for this person.` : "No line's Orders page is opened for this person.");
const NOTHING_YET = "No production is recorded in the app yet.";

/** A watch as a read tool: the same frame (the lines seen, nothing recorded yet, a link per order), its own words. */
function watchTool<D>(w: Watch<D>, t: { name: string; title: string; description: string; extra?: (data: D, lines: readonly ProductLine[]) => Record<string, unknown> }): ReadTool<LineInput> {
  return {
    kind: "read", name: t.name, title: t.title, description: t.description, cacheable: true, access: "tracker.read",
    schema: { type: "object", additionalProperties: false, properties: { line: LINE_PROP } },
    parse: (raw) => { const line = lineOf(raw); return typeof line === "string" && !isProductLine(line) ? line : { line: line as ProductLine | undefined }; },
    run: guarded(async (i, ctx) => {
      const lines = linesSeen(ctx.hidden, i.line);
      if (lines.length === 0) return { ok: false, text: notOpened(i.line) };
      const data = await w.read(ctx.now);
      if (!data) return { ok: true, text: NOTHING_YET };
      const byLine = w.byLine(data);
      return json(
        { found: countOn(byLine, lines), byLine: onLines(byLine, lines), ...t.extra?.(data, lines) },
        lines.flatMap((l) => byLine[l]).slice(0, 20).map((o) => ({ label: `${o.line} ${o.mo}`, href: o.href })),
      );
    }, t.title.toLowerCase()),
  };
}
export const getDeliveryRisk = watchTool(RISK_WATCH, {
  name: "get_delivery_risk",
  title: "Checking the orders at risk of missing their due day",
  description:
    "The open orders that will miss their due day, judged by the tracking engine (ADR 0062): due within the next 3 working days and the line's projection finishes them after it (the projection = what the line still has to make up to and including the order, by plan rank, over the line's target a day). TR's due day is the weekly sheet in force; LV and MB the end of their plan month. An order already Delayed is not here (get_production_report parts delayed lists those); a line with no target a day is not judged. Per line TR, LV, MB, each order with planned, done, remaining, due, projected finish and a link to the Orders page. Only the lines whose Orders page the person sees. Say the projection is the line's queue over its target a day when you cite it.",
  extra: (r) => ({ asOf: r.asOf, workdaysAhead: r.workdays }),
});

export const getStuckWork = watchTool(STUCK_WATCH, {
  name: "get_stuck_work",
  title: "Checking the work that stopped",
  description:
    `The orders that stopped and where each waits (ADR 0063): started, not finished, and no paper placed on them on their line's last ${STUCK_PAPER_DAYS} recorded days (a day off has no papers, so it never makes an order look stopped). waitsAt = the first making stage not done (TR: the component and stage, e.g. "Tank · Welding"; LV / MB: Punching, Bending or Painting), or "On hold at …" with the planner's note. lastPaper = the last day a paper was placed on it (null = none since the app records: it sits from before). An order not started yet is not here. Per line TR, LV, MB, each with a link to the Orders page. Only the lines whose Orders page the person sees. For why an order is late use get_production_report parts delayed; for one order's parts its Parts window.`,
  extra: (s, lines) => ({ judgedOnPaperDays: Object.fromEntries(lines.map((x) => [x, s.paperDays[x]])) }),
});

export const getWeekSummary: ReadTool<{ week_of?: string; line?: ProductLine }> = {
  kind: "read", name: "get_week_summary", title: "Reading the week's summary", cacheable: true, access: "report.read",
  description:
    "The factory week's summary (Saturday to Friday; the week of week_of, default this week to today; the Saturday inbox report sends the week before): per line TR, LV, MB the units made in the week (whole units, the engine's done on the week's last recorded day minus the day before the week), the plan to date (planned, done, remaining, achievement: the Dashboard's, every MO of the line's plans), TR's weekly sheet of the week (pieces promised and done at their last stage, to date), the Delayed MOs with their typed reasons (Management report notes) ranked, and the week's unplanned machine stops by cause and the machines that lost most, with stops.trend: the machine that stopped most against its own usual week (the mean of the " + TREND_WEEKS + " weeks before from its first week with a stop, over usualWeeks weeks; before = those " + TREND_WEEKS + " weeks, oldest first; cut = the week is still running, so its hours are the week so far) and the machines whose stops grow week on week (rose two weeks running, the last by " + GROW_MIN_H + " h at least; never on a week still running) (only when the person sees Records). For why a machine stops use get_delay_pareto over its weeks. `markdown` is the summary in words: say it, then answer what was asked. Only the lines whose Orders page the person sees.",
  schema: { type: "object", additionalProperties: false, properties: { week_of: { type: "string", format: "date", description: "Any day of the week (YYYY-MM-DD); today when left out." }, line: LINE_PROP } },
  parse: (raw) => {
    const line = lineOf(raw);
    if (typeof line === "string" && !isProductLine(line)) return line;
    return raw.week_of !== undefined && (typeof raw.week_of !== "string" || parseISODate(raw.week_of) === null) ? "week_of is a day, YYYY-MM-DD" : { week_of: raw.week_of as string | undefined, line: line as ProductLine | undefined };
  },
  run: guarded(async (i, ctx) => {
    const lines = linesSeen(ctx.hidden, i.line);
    if (lines.length === 0) return { ok: false, text: notOpened(i.line) };
    const { from, to } = summaryWeek(pastDayOr(i.week_of, ctx.todayISO), ctx.todayISO);
    const got = await weekSummary(from, to, ctx.now);
    if (!got) return { ok: true, text: NOTHING_YET };
    const s = { ...got, stops: ctx.hidden.has("shifts") ? null : got.stops };
    return json({ ...s, lines: s.lines.filter((l) => lines.includes(l.line)), markdown: weekSummaryMarkdown(s, lines) }, [{ label: "Reports", href: "/reports" }]);
  }, "read the week's summary"),
};

export const getNotSupplied = watchTool(NOT_SUPPLIED_WATCH, {
  name: "get_not_supplied",
  title: "Checking the finished orders not on the MTR",
  description: "The transformer orders the papers finish in full (done = whole units, every component at its last stage) that the MTR has supplied fewer of to Area 2 (#628 phase 5): either the supply lags or the MTR sheet misses rows. Each with planned, done, supplied, waiting (planned − supplied) and an Orders page link. TR only (panels and meter boxes have no MTR). Only when the person sees the TR Orders page.",
});

export const getMissingPapers: ReadTool<{ day?: string }> = {
  kind: "read", name: "get_missing_papers", title: "Checking the papers not recorded yet", cacheable: true, access: "log.read",
  description: "The papers a factory day expected (Plant setup's expected papers per department and shift) that are not recorded yet, and received of expected (#628 phase 5; Hermes reads it at 10:00 and chases the missing ones). day = YYYY-MM-DD, default the last working day before today. A shift ticked No production counts as received. machines = the machines that wrote that shift on 8 or more of the last 10 working days and nothing on this one (their department's other papers are in); coming = said on Today to be still to come. Use it to chase the supervisors for the photos.",
  schema: { type: "object", additionalProperties: false, properties: { day: { type: "string", format: "date", description: "The factory day (YYYY-MM-DD); the last working day when left out." } } },
  parse: (raw) => (raw.day !== undefined && (typeof raw.day !== "string" || parseISODate(raw.day) === null) ? "day is YYYY-MM-DD" : { day: raw.day as string | undefined }),
  run: guarded(async (i, ctx) => {
    const day = i.day ?? (await lastWorkingDayBefore(ctx.now));
    const owed = day ? await owedPapers(day, "full", ctx.now) : null;
    if (!day || !owed) return { ok: true, text: NOTHING_YET };
    const { under: _under, later: _later, quiet: _quiet, ...papers } = owed;
    return json({ ...papers, missing: notIn(owed) }, [{ label: "Today", href: machinesHref(day) }]);
  }, "check the papers"),
};

export const getWipAging: ReadTool<LineInput> = {
  kind: "read", name: "get_wip_aging", title: "Checking how long the work in progress has been open", cacheable: true, access: "tracker.read",
  description: "The work in progress per line, oldest first (#628 phase 5): open orders with something left on which a paper was placed, each with its first paper day (the first the app has: work from before the app counts from there) and ageDays = calendar days since. With required, complete, remaining and an Orders page link. For orders that stopped (no paper lately) use get_stuck_work. Only the lines whose Orders page the person sees.",
  schema: { type: "object", additionalProperties: false, properties: { line: LINE_PROP } },
  parse: (raw) => { const line = lineOf(raw); return typeof line === "string" && !isProductLine(line) ? line : { line: line as ProductLine | undefined }; },
  run: guarded(async (i, ctx) => {
    const lines = linesSeen(ctx.hidden, i.line);
    if (lines.length === 0) return { ok: false, text: notOpened(i.line) };
    const w = await engineWipAging(ctx.now);
    if (!w) return { ok: true, text: NOTHING_YET };
    return json({ asOf: w.asOf, found: countOn(w.byLine, lines), byLine: onLines(w.byLine, lines) }, lines.flatMap((l) => w.byLine[l]).slice(0, 20).map((o) => ({ label: `${o.line} ${o.mo}`, href: o.href })));
  }, "check the work in progress"),
};

export const getAlerts: ReadTool<Record<string, never>> = {
  kind: "read", name: "get_alerts", title: "Reading today's alerts", access: "report.read",
  description:
    "Today's alerts, ready to send on (#628 phase 5; the app has no inbox: Hermes sends them to the person on WhatsApp at 07:00 Riyadh): each watch with something to say (orders at risk of missing their due day, started work that stopped, transformer orders finished but not all on the MTR, components the floor's own pace finishes after their due day), on Saturdays last week's summary. Each alert = tag, title, kind (alert | report) and markdown, for the lines and screens this account sees. dayOff = true and no alerts on a factory day off (or before anything is recorded). The missing papers are not here: at 10:00 read get_missing_papers. The app keeps no record of what was sent: send once a day.",
  schema: { type: "object", additionalProperties: false, properties: {} },
  run: guarded(async (_i, ctx) => {
    const alerts = await alertsOf(ctx.hidden, ctx.now);
    return json({ day: ctx.todayISO, dayOff: alerts === null, alerts: alerts ?? [] });
  }, "read today's alerts"),
};

export const WATCH_TOOLS = [getDeliveryRisk, getStuckWork, getWeekSummary, getNotSupplied, getMissingPapers, getWipAging, getAlerts] as const;
