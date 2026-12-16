import "server-only";
import { canSee } from "@/lib/domain/access";
import { factoryDayISO } from "@/lib/domain/dates";
import { addDaysISO, presetRange, weekStartISO } from "@/lib/domain/dateSlicer";
import { formatDayShort } from "@/lib/domain/format";
import { weekSummaryMarkdown, type WeekSummary } from "@/lib/tracking/weekSummary";
import { engineDayOff } from "./tracking";
import { WATCHES, linesSeen } from "./watches";
import { weekSummary } from "./weekSummary";
import { prisma } from "@/lib/db";
import { toISODate } from "@/lib/domain/dates";
import { requestsDueMarkdown } from "@/lib/domain/requests";

// The day's alerts (#628 phase 5; Beda 14-12: the inbox is gone, Hermes sends them on WhatsApp): every watch of
// lib/server/watches.ts (#522 orders at risk, #523 work that stopped, finished not on the MTR), on Saturdays the summary
// of the week before (#530, lib/server/weekSummary.ts) and on Thursdays the week so far. The engine's judgement, never a figure of the alert's own, for the lines and screens the
// reading account sees; nothing on a day off by Plant setup's off days (ADR 0083). Read by the API's get_alerts
// (lib/server/ai/tools/watch.ts); when to send and to whom is Hermes's (the app keeps no claim and sends nothing).

export interface Alert { tag: string; title: string; kind: "alert" | "report"; markdown: string }

/** The alerts of the factory day of `now` for an account whose hidden screens are `hidden`; null when the factory is off
 *  that day or nothing is recorded yet. A read that fails (a watch, the week's report) is left out (logged), the others still come. */
export async function alertsOf(hidden: ReadonlySet<string>, now: Date): Promise<Alert[] | null> {
  if ((await engineDayOff(now)) !== false) return null;
  const day = factoryDayISO(now), seen = linesSeen(hidden);
  if (!canSee(hidden, "report.read") || seen.length === 0) return [];
  const [reads, week] = await Promise.all([Promise.allSettled(WATCHES.map((w) => w.read(now))), weekReport(day, now).catch((e) => { console.error("alerts: the week's report failed", e); return null; })]);
  const out: Alert[] = [];
  if (week) out.push({ tag: week.tag, title: week.title, kind: "report", markdown: weekSummaryMarkdown(hidden.has("shifts") ? { ...week.s, stops: null } : week.s, seen) });
  WATCHES.forEach((w, i) => {
    const r = reads[i];
    if (r.status === "rejected") { console.error(`alerts: the ${w.tag} read failed`, r.reason); return; }
    if (!r.value) return;
    const byLine = w.byLine(r.value), lines = seen.filter((l) => byLine[l].length > 0);
    if (lines.length) out.push({ tag: w.tag, title: w.title(day), kind: "alert", markdown: w.markdown(r.value, lines) });
  });
  const requests = canSee(hidden, "requests.read") ? await requestsDue(day).catch((e) => { console.error("alerts: the requests read failed", e); return ""; }) : "";
  if (requests) out.push({ tag: "requests-due", title: `Requests due · ${formatDayShort(day)}`, kind: "alert", markdown: requests });
  return out;
}

/** The open requests due by the day (#998), in the alert's words; "" when none. */
async function requestsDue(day: string): Promise<string> {
  const rows = await prisma.request.findMany({ where: { status: { in: ["new", "doing"] }, due: { not: null } }, select: { id: true, fromName: true, subject: true, due: true, status: true, priority: true } });
  return requestsDueMarkdown(rows.map((r) => ({ ...r, due: r.due ? toISODate(r.due) : null })), day);
}

interface WeekReport { tag: string; title: string; s: WeekSummary }

/** On a Saturday, the summary of the factory week that ended the day before (#530); on a Thursday, the week so far
 *  (Saturday to yesterday, #628 phase 5); null on other days. */
async function weekReport(day: string, now: Date): Promise<WeekReport | null> {
  const start = weekStartISO(day);
  if (start === day) {
    const { from, to } = presetRange("lastWeek", day);
    const s = await weekSummary(from, to, now);
    return s && { tag: "week-summary", title: `Last week's summary · ${formatDayShort(from)} – ${formatDayShort(to)}`, s };
  }
  if (addDaysISO(start, THURSDAY) !== day) return null;
  const to = addDaysISO(day, -1);
  const s = await weekSummary(start, to, now);
  return s && { tag: "week-so-far", title: `This week so far · ${formatDayShort(start)} – ${formatDayShort(to)}`, s };
}

/** Thursday's place in the factory week (Saturday = 0): the last working day before the Friday off. */
const THURSDAY = 5;
