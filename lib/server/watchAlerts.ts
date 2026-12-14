import "server-only";
import { prisma } from "@/lib/db";
import { canSee } from "@/lib/domain/access";
import { factoryClock, factoryDayISO } from "@/lib/domain/dates";
import { countOn } from "@/lib/tracking/watchList";
import { hiddenTabsOf } from "./auth";
import { pushTo } from "./push";
import { engineDayOff } from "./tracking";
import { WATCHES, linesSeen } from "./watches";
import { weekSummary } from "./weekSummary";
import { presetRange, weekStartISO } from "@/lib/domain/dateSlicer";
import { formatDayShort } from "@/lib/domain/format";
import { weekSummaryMarkdown, type WeekSummary } from "@/lib/tracking/weekSummary";

// The app's own morning alerts: every watch of lib/server/watches.ts (#522 orders at risk, #523 work that stopped, ...)
// and on Saturdays the summary of the week before (#530, lib/server/weekSummary.ts),
// sent by the clock (lib/server/clock.ts) into the inbox with a push: the engine's judgement, never a figure of the
// alert's own. Each goes to whom sees the line's Plan Tracker and the Dashboard (the people who run the floor, not every
// clerk), once a factory day (the day is claimed in AppState.alertsDayISO, so a busy clock, a second tick or a deleted
// inbox item never sends it twice), only when there is something to say, and not on a day off by Plant setup's off days (ADR 0083).

/** The factory hour the morning alerts go out at (Riyadh). */
const MORNING_HOUR = 7;
/** A claim older than this is a run that died: the next tick takes the day again. */
const STALE_CLAIM_MS = 10 * 60_000;

/** Takes the day for this run: true when no run has sent it nor is sending it. Compare-and-set on the value read. */
export async function claimDay(day: string, now: Date): Promise<{ was: string | null } | null> {
  const s = await prisma.appState.findUnique({ where: { id: 1 }, select: { alertsDayISO: true } });
  if (!s) return null;
  const was = s.alertsDayISO;
  if (was === day || (was?.startsWith(`${day}@`) && now.getTime() - Number(was.slice(day.length + 1)) < STALE_CLAIM_MS)) return null;
  const r = await prisma.appState.updateMany({ where: { id: 1, alertsDayISO: was }, data: { alertsDayISO: `${day}@${now.getTime()}` } });
  return r.count === 1 ? { was } : null;
}

export async function morningAlerts(now: Date): Promise<void> {
  if (Number(factoryClock(now).hour) !== MORNING_HOUR) return;
  const day = factoryDayISO(now);
  const claim = await claimDay(day, now);
  if (!claim) return;
  try {
    await sendMorningAlerts(day, now);
    await prisma.appState.update({ where: { id: 1 }, data: { alertsDayISO: day } });
  } catch (e) {
    // nothing was sent (the engine or the accounts could not be read): give the day back, the next tick tries again
    await prisma.appState.update({ where: { id: 1 }, data: { alertsDayISO: claim.was } }).catch(() => {});
    throw e;
  }
}

async function sendMorningAlerts(day: string, now: Date): Promise<void> {
  if ((await engineDayOff(now)) !== false) return; // a day off, or nothing recorded yet
  // each watch stands on its own read: one that fails never holds back the others
  const [reads, week] = await Promise.all([Promise.allSettled(WATCHES.map((w) => w.read(now))), saturdaySummary(day, now)]);
  const ready = WATCHES.flatMap((w, i) => {
    const r = reads[i];
    if (r.status === "rejected") console.error(`alerts: the ${w.tag} read failed`, r.reason);
    return r.status === "fulfilled" && r.value ? [{ w, data: r.value, byLine: w.byLine(r.value) }] : [];
  });
  if (ready.length === 0 && !week) return;
  for (const u of await prisma.user.findMany({ where: { active: true } })) {
    const hidden = hiddenTabsOf(u);
    if (!canSee(hidden, "report.read")) continue;
    const seen = linesSeen(hidden);
    if (week && seen.length) await send(u.id, WEEK_TAG, week.title, weekSummaryMarkdown(hidden.has("shifts") ? { ...week.s, stops: null } : week.s, seen), `Last week's summary (${seen.join(", ")}) is in your inbox.`, "report");
    for (const { w, data, byLine } of ready) {
      const lines = seen.filter((l) => byLine[l].length > 0);
      if (lines.length === 0) continue;
      await send(u.id, w.tag, w.title(day), w.markdown(data, lines), w.push(countOn(byLine, lines), lines));
    }
  }
}

/** One alert into a person's inbox, with its push (the week's summary is a report: the inbox's Reports tab). One
 *  person's failed write never stops the others' (the day is then taken: nobody gets it twice). */
async function send(userId: number, tag: string, title: string, body: string, push: string, kind: "message" | "report" = "message"): Promise<void> {
  try {
    await prisma.aiInboxItem.create({ data: { userId, kind, title, body, fromName: "The app" } });
    await pushTo(userId, { title, body: push, url: "/inbox", tag });
  } catch (e) {
    console.error(`alerts: the ${tag} alert to user ${userId} failed`, e);
  }
}

const WEEK_TAG = "week-summary";
/** On a Saturday, the summary of the factory week that ended the day before (#530); null on other days. Read before
 *  anything is sent: a failed read throws, the day is given back and the next tick of the hour tries the whole run again. */
async function saturdaySummary(day: string, now: Date): Promise<{ title: string; s: WeekSummary } | null> {
  if (weekStartISO(day) !== day) return null;
  const { from, to } = presetRange("lastWeek", day);
  const s = await weekSummary(from, to, now);
  return s && { title: `Last week's summary · ${formatDayShort(from)} – ${formatDayShort(to)}`, s };
}
