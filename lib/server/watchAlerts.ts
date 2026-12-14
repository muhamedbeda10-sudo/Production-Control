import "server-only";
import { prisma } from "@/lib/db";
import { canSee } from "@/lib/domain/access";
import { factoryClock, factoryDayISO } from "@/lib/domain/dates";
import { countOn } from "@/lib/tracking/watchList";
import { hiddenTabsOf } from "./auth";
import { pushTo } from "./push";
import { engineDayOff, lastWorkingDayBefore, papersOfDay } from "./tracking";
import { papersNudgeMarkdown, papersOfDayOf } from "@/lib/tracking/papersNudge";
import { WATCHES, linesSeen } from "./watches";
import { weekSummary } from "./weekSummary";
import { addDaysISO, presetRange, weekStartISO } from "@/lib/domain/dateSlicer";
import type { PlateNeed } from "@/lib/domain/plateNeed";
import { laserTimes } from "./laserTimes";
import { planPlateNeed } from "./plateNeed";
import { formatDayShort } from "@/lib/domain/format";
import { weekAheadMarkdown, weekSummaryMarkdown, type WeekLaser, type WeekSummary } from "@/lib/tracking/weekSummary";

// The app's own morning alerts: every watch of lib/server/watches.ts (#522 orders at risk, #523 work that stopped, ...)
// and on Saturdays the summary of the week before (#530, lib/server/weekSummary.ts), on Thursdays the week so far with
// the lasers' use and the plate the plans still need (#628 phase 5),
// sent by the clock (lib/server/clock.ts) into the inbox with a push: the engine's judgement, never a figure of the
// alert's own. Each goes to whom sees the line's Plan Tracker and the Dashboard (the people who run the floor, not every
// clerk), once a factory day (the day is claimed in AppState.alertsDayISO, so a busy clock, a second tick or a deleted
// inbox item never sends it twice), only when there is something to say, and not on a day off by Plant setup's off days (ADR 0083).

/** The factory hour the morning alerts go out at (Riyadh). */
const MORNING_HOUR = 7;
/** A claim older than this is a run that died: the next tick takes the day again. */
const STALE_CLAIM_MS = 10 * 60_000;

/** The factory hour the missing-papers nudge goes out at (Riyadh): the night shift's papers have had the morning. */
const NUDGE_HOUR = 10;
type ClaimField = "alertsDayISO" | "nudgeDayISO";

/** Takes the day for this run: true when no run has sent it nor is sending it. Compare-and-set on the value read. */
export async function claimDay(day: string, now: Date, field: ClaimField = "alertsDayISO"): Promise<{ was: string | null } | null> {
  const s = await prisma.appState.findUnique({ where: { id: 1 }, select: { [field]: true } as Record<ClaimField, boolean> });
  if (!s) return null;
  const was = (s as Record<ClaimField, string | null>)[field];
  if (was === day || (was?.startsWith(`${day}@`) && now.getTime() - Number(was.slice(day.length + 1)) < STALE_CLAIM_MS)) return null;
  const r = await prisma.appState.updateMany({ where: { id: 1, [field]: was }, data: { [field]: `${day}@${now.getTime()}` } });
  return r.count === 1 ? { was } : null;
}

/** Runs `send` once a factory day at `hour`, claimed in `field`; a failed run gives the day back for the next tick. */
async function onceADay(now: Date, hour: number, field: ClaimField, send: (day: string) => Promise<void>): Promise<void> {
  if (Number(factoryClock(now).hour) !== hour) return;
  const day = factoryDayISO(now);
  const claim = await claimDay(day, now, field);
  if (!claim) return;
  try {
    await send(day);
    await prisma.appState.update({ where: { id: 1 }, data: { [field]: day } });
  } catch (e) {
    // nothing was sent (the engine or the accounts could not be read): give the day back, the next tick tries again
    await prisma.appState.update({ where: { id: 1 }, data: { [field]: claim.was } }).catch(() => {});
    throw e;
  }
}

export const morningAlerts = (now: Date) => onceADay(now, MORNING_HOUR, "alertsDayISO", (day) => sendMorningAlerts(day, now));

/** The 10:00 nudge (#628 phase 5): the last working day's expected papers not recorded yet, to whom sees the Log (Beda,
 *  and Hermes, who chases them on WhatsApp). Nothing when every paper is in or the factory is off today. */
export const papersNudge = (now: Date) => onceADay(now, NUDGE_HOUR, "nudgeDayISO", async () => {
  if ((await engineDayOff(now)) !== false) return;
  const day = await lastWorkingDayBefore(now);
  const chips = day ? await papersOfDay(day) : null;
  if (!day || !chips) return;
  const p = papersOfDayOf(day, chips);
  if (p.missing.length === 0) return;
  const title = `Papers missing · ${formatDayShort(day)}`;
  for (const u of await prisma.user.findMany({ where: { active: true } })) {
    if (!canSee(hiddenTabsOf(u), "log.read")) continue;
    await send(u.id, "papers-missing", title, papersNudgeMarkdown(p), `${p.missing.length} of ${p.expected} papers of ${formatDayShort(day)} are not recorded yet.`);
  }
});

async function sendMorningAlerts(day: string, now: Date): Promise<void> {
  if ((await engineDayOff(now)) !== false) return; // a day off, or nothing recorded yet
  // each watch stands on its own read: one that fails never holds back the others
  const [reads, week] = await Promise.all([Promise.allSettled(WATCHES.map((w) => w.read(now))), weekReport(day, now)]);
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
    if (week && seen.length) {
      const ahead = week.ahead && weekAheadMarkdown(seen.includes("TR") && canSee(hidden, "laserTimes.read") ? week.ahead.lasers : null, seen.includes("TR") && canSee(hidden, "machinePlan.read") ? week.ahead.plate : null);
      await send(u.id, week.tag, week.title, weekSummaryMarkdown(hidden.has("shifts") ? { ...week.s, stops: null } : week.s, seen) + (ahead || ""), `${week.push} (${seen.join(", ")}) is in your inbox.`, "report");
    }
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

interface WeekReport { tag: string; title: string; push: string; s: WeekSummary; ahead: { lasers: WeekLaser[] | string | null; plate: PlateNeed | string | null } | null }

/** On a Saturday, the summary of the factory week that ended the day before (#530); on a Thursday, the week so far
 *  (Saturday to yesterday) with the lasers' use and the plate the plans still need (#628 phase 5); null on other days.
 *  The summary is read before anything is sent: a failed read throws, the day is given back and the next tick of the
 *  hour tries the whole run again. The Thursday extras stand on their own reads: one that fails is left out. */
async function weekReport(day: string, now: Date): Promise<WeekReport | null> {
  const start = weekStartISO(day);
  if (start === day) {
    const { from, to } = presetRange("lastWeek", day);
    const s = await weekSummary(from, to, now);
    return s && { tag: "week-summary", title: `Last week's summary · ${formatDayShort(from)} – ${formatDayShort(to)}`, push: "Last week's summary", s, ahead: null };
  }
  if (addDaysISO(start, THURSDAY) !== day) return null;
  const to = addDaysISO(day, -1);
  const [s, lasers, plate] = await Promise.all([
    weekSummary(start, to, now),
    laserTimes({ from: start, to }).then((v) => (typeof v === "string" ? v : v.lasers.map((l) => ({ code: l.code, name: l.machine.name, use: l.use }))), (e) => { console.error("thursday report: the lasers' read failed", e); return null; }),
    planPlateNeed().catch((e) => { console.error("thursday report: the plate need failed", e); return null; }),
  ]);
  return s && { tag: "week-so-far", title: `This week so far · ${formatDayShort(start)} – ${formatDayShort(to)}`, push: "This week so far", s, ahead: { lasers, plate } };
}

/** Thursday's place in the factory week (Saturday = 0): the last working day before the Friday off. */
const THURSDAY = 5;
