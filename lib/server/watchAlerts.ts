import "server-only";
import { prisma } from "@/lib/db";
import { canSee } from "@/lib/domain/access";
import { factoryClock, factoryDayISO, isFridayISO } from "@/lib/domain/dates";
import { PRODUCT_LINES } from "@/lib/domain/lines";
import { deliveryRiskMarkdown } from "@/lib/tracking/deliveryRisk";
import { hiddenTabsOf } from "./auth";
import { pushTo } from "./push";
import { engineDeliveryRisk } from "./tracking";

// The app's own morning alerts (#509, the assistant's ideas list), sent by the clock (lib/server/clock.ts) into the
// inbox, with a push: the engine's judgement, never a figure of the alert's own. Each goes to whom sees the line's Plan
// Tracker and the Dashboard (the people who run the floor, not every clerk), once a factory day, only when there is
// something to say. The plant's Friday is off.

/** The factory hour the morning alerts go out at (Riyadh). */
export const MORNING_HOUR = 7;

/** An inbox title of one day: what marks it sent (an alert is never sent twice the same day). */
export const riskTitle = (day: string) => `Orders at risk of missing their due day · ${day.slice(8, 10)}-${day.slice(5, 7)}`;

export async function morningAlerts(now: Date): Promise<void> {
  const day = factoryDayISO(now);
  if (Number(factoryClock(now).hour) !== MORNING_HOUR || isFridayISO(day)) return;
  const title = riskTitle(day);
  const users = await prisma.user.findMany({ where: { active: true } });
  const sent = new Set((await prisma.aiInboxItem.findMany({ where: { title, createdAt: { gte: new Date(now.getTime() - 86_400_000) } }, select: { userId: true } })).map((r) => r.userId));
  const due = users.filter((u) => !sent.has(u.id));
  if (due.length === 0) return;
  const risk = await engineDeliveryRisk();
  if (!risk) return;
  for (const u of due) {
    const hidden = hiddenTabsOf(u);
    if (!canSee(hidden, "report.read")) continue;
    const lines = PRODUCT_LINES.filter((l) => canSee(hidden, "tracker.read", l) && risk.byLine[l].length > 0);
    if (lines.length === 0) continue;
    const n = lines.reduce((s, l) => s + risk.byLine[l].length, 0);
    await prisma.aiInboxItem.create({ data: { userId: u.id, kind: "message", title, body: deliveryRiskMarkdown(risk, lines), fromName: "The app" } });
    await pushTo(u.id, { title, body: `${n} order${n === 1 ? "" : "s"} (${lines.join(", ")}) will miss the due day at the line's pace.`, url: "/inbox", tag: "delivery-risk" });
  }
}
