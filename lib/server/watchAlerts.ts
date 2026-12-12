import "server-only";
import { prisma } from "@/lib/db";
import { canSee } from "@/lib/domain/access";
import { factoryClock, factoryDayISO } from "@/lib/domain/dates";
import { formatDayShort } from "@/lib/domain/format";
import { PRODUCT_LINES } from "@/lib/domain/lines";
import { deliveryRiskMarkdown, riskCount } from "@/lib/tracking/deliveryRisk";
import { stuckCount, stuckWorkMarkdown } from "@/lib/tracking/stuckWork";
import { hiddenTabsOf } from "./auth";
import { pushTo } from "./push";
import { engineDayOff, engineDeliveryRisk, engineStuckWork } from "./tracking";

// The app's own morning alerts (#509, the assistant's ideas list: #522 orders at risk, #523 work that stopped), sent
// by the clock (lib/server/clock.ts) into the inbox, with a push: the engine's judgement, never a figure of the alert's own. Each goes to whom sees the line's Plan
// Tracker and the Dashboard (the people who run the floor, not every clerk), once a factory day (the day is claimed in
// AiSettings.alertsDayISO, so a busy clock, a second tick or a deleted inbox item never sends it twice), only when there
// is something to say, and not on a day off by the Lists' weekend.

/** The factory hour the morning alerts go out at (Riyadh). */
const MORNING_HOUR = 7;
/** A claim older than this is a run that died: the next tick takes the day again. */
const STALE_CLAIM_MS = 10 * 60_000;

/** The inbox titles of one day's alerts. */
const riskTitle = (day: string) => `Orders at risk of missing their due day · ${formatDayShort(day)}`;
const stuckTitle = (day: string) => `Work that stopped · ${formatDayShort(day)}`;

/** One morning alert to one person: its inbox title and words, the push line and its tag. */
interface Alert { title: string; body: string; push: string; tag: string }

/** Takes the day for this run: true when no run has sent it nor is sending it. Compare-and-set on the value read. */
export async function claimDay(day: string, now: Date): Promise<{ was: string | null } | null> {
  const s = await prisma.aiSettings.findUnique({ where: { id: 1 }, select: { alertsDayISO: true } });
  if (!s) return null;
  const was = s.alertsDayISO;
  if (was === day || (was?.startsWith(`${day}@`) && now.getTime() - Number(was.slice(day.length + 1)) < STALE_CLAIM_MS)) return null;
  const r = await prisma.aiSettings.updateMany({ where: { id: 1, alertsDayISO: was }, data: { alertsDayISO: `${day}@${now.getTime()}` } });
  return r.count === 1 ? { was } : null;
}

export async function morningAlerts(now: Date): Promise<void> {
  if (Number(factoryClock(now).hour) !== MORNING_HOUR) return;
  const day = factoryDayISO(now);
  const claim = await claimDay(day, now);
  if (!claim) return;
  try {
    await sendMorningAlerts(day, now);
    await prisma.aiSettings.update({ where: { id: 1 }, data: { alertsDayISO: day } });
  } catch (e) {
    // nothing was sent (the engine or the accounts could not be read): give the day back, the next tick tries again
    await prisma.aiSettings.update({ where: { id: 1 }, data: { alertsDayISO: claim.was } }).catch(() => {});
    throw e;
  }
}

async function sendMorningAlerts(day: string, now: Date): Promise<void> {
  if ((await engineDayOff(now)) !== false) return; // a day off, or nothing recorded yet
  // each alert stands on its own read: one that fails never holds back the other
  const [riskRead, stuckRead] = await Promise.allSettled([engineDeliveryRisk(now), engineStuckWork(now)]);
  for (const r of [riskRead, stuckRead]) if (r.status === "rejected") console.error("alerts: a morning read failed", r.reason);
  const risk = riskRead.status === "fulfilled" ? riskRead.value : null, stuck = stuckRead.status === "fulfilled" ? stuckRead.value : null;
  if (!risk && !stuck) return;
  for (const u of await prisma.user.findMany({ where: { active: true } })) {
    const hidden = hiddenTabsOf(u);
    if (!canSee(hidden, "report.read")) continue;
    const seen = PRODUCT_LINES.filter((l) => canSee(hidden, "tracker.read", l));
    const alerts: Alert[] = [];
    const riskLines = risk ? seen.filter((l) => risk.byLine[l].length > 0) : [];
    if (risk && riskLines.length) {
      const n = riskCount(risk, riskLines);
      alerts.push({ title: riskTitle(day), body: deliveryRiskMarkdown(risk, riskLines), tag: "delivery-risk", push: `${n} order${n === 1 ? "" : "s"} (${riskLines.join(", ")}) will miss the due day at the line's pace.` });
    }
    const stuckLines = stuck ? seen.filter((l) => stuck.byLine[l].length > 0) : [];
    if (stuck && stuckLines.length) {
      const n = stuckCount(stuck, stuckLines);
      alerts.push({ title: stuckTitle(day), body: stuckWorkMarkdown(stuck, stuckLines), tag: "stuck-work", push: `${n} started order${n === 1 ? "" : "s"} (${stuckLines.join(", ")}) had no paper on the last recorded days.` });
    }
    // one person's failed write never stops the others' (the day is then taken: nobody gets it twice)
    for (const a of alerts) {
      try {
        await prisma.aiInboxItem.create({ data: { userId: u.id, kind: "message", title: a.title, body: a.body, fromName: "The app" } });
        await pushTo(u.id, { title: a.title, body: a.push, url: "/inbox", tag: a.tag });
      } catch (e) {
        console.error(`alerts: the ${a.tag} alert to user ${u.id} failed`, e);
      }
    }
  }
}
