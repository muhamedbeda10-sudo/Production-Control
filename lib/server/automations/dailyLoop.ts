import "server-only";
import type { AiSettings, User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { effectiveUser, hiddenTabsOf } from "@/lib/server/auth";
import { getAiSettings } from "@/lib/server/ai/access";
import { deliverToInbox } from "@/lib/server/inbox";
import { dataGuardFindings } from "@/lib/server/dataGuard";
import { offDays } from "./store";
import { askUnattended, onceToday } from "./unattended";
import { LOOP_KINDS, LOOP_TITLE, loopContext, loopQuestion, type LoopKind } from "@/lib/domain/ai";
import { guardReport } from "@/lib/domain/dataGuard";
import { factoryClockHHMM, factoryDayISO } from "@/lib/domain/dates";

// The daily planning loop — the plant owner's, on the factory clock, off
// until they turn it on (AI assistant settings): in the morning the day's
// plan per department, at midday a check of what was recorded against it
// with the corrections, at night the data guard — what looks wrong in the
// day's records, each fix prepared or sent to someone as a message. Each run
// is the assistant as the owner (unattended.ts), and lands in their inbox;
// every change waits for approval. Once a day each, on working days; a tick
// that is late runs what it missed.

/** The run already done today — a server-side mark on the owner's account. */
const RAN_ON = (kind: LoopKind) => `ai:loop:${kind}On`;
/** Who the loop's inbox items are from. */
const LOOP_FROM = "The daily planning loop";

/** The loop's runs due now, until the deadline. The number run. */
export async function runDailyLoop(o: { now: Date; deadline: number }): Promise<number> {
  const s = await getAiSettings();
  if (s.loopPaused) return 0;
  const clock = factoryClockHHMM(o.now);
  const at: Record<LoopKind, string> = { plan: s.planAt, check: s.checkAt, guard: s.guardAt };
  const due = LOOP_KINDS.filter((kind) => clock >= at[kind]);
  if (due.length === 0) return 0;
  const today = factoryDayISO(o.now);
  if ((await offDays(o.now))(today)) return 0;
  const ownerRow = await prisma.user.findFirst({ where: { isOwner: true, active: true } });
  if (!ownerRow) return 0;
  const owner = effectiveUser(ownerRow);
  let ran = 0;
  for (const kind of due) {
    if (Date.now() > o.deadline) break;
    try {
      if (await onceToday(owner, RAN_ON(kind), today, () => runFor(kind, owner, o.now, s))) ran++;
    } catch (e) {
      console.error(`daily loop: ${kind} failed`, e);
    }
  }
  return ran;
}

/** This morning's plan, as the loop sent it to the owner's inbox — what the
 *  midday check judges against (the loop's own item, not one somebody sent
 *  under that title). */
async function morningPlanOf(userId: number, today: string): Promise<string | null> {
  const item = await prisma.aiInboxItem.findFirst({ where: { userId, title: LOOP_TITLE.plan(today), fromName: LOOP_FROM, fromUserId: null }, orderBy: { id: "desc" }, select: { body: true } });
  return item?.body ?? null;
}

/** One run of the loop as the owner, into their inbox — true when it went
 *  out. The guard sends nothing when nothing looks wrong. */
async function runFor(kind: LoopKind, owner: User, now: Date, settings: AiSettings): Promise<boolean> {
  const today = factoryDayISO(now);
  let guard: string | undefined;
  if (kind === "guard") {
    const findings = await dataGuardFindings(today, hiddenTabsOf(owner));
    if (findings.length === 0) return false;
    guard = guardReport(findings);
  }
  const morningPlan = kind === "check" ? await morningPlanOf(owner.id, today) : null;
  const answer = await askUnattended(owner, now, settings, {
    label: LOOP_TITLE[kind](today),
    question: (language) => loopQuestion(kind, { language, morningPlan, guardReport: guard }),
    context: (may) => loopContext(kind, { owner: owner.name, now, ...may }),
  });
  if (!answer) return false;
  await deliverToInbox([{
    userId: owner.id,
    kind: answer.actionIds.length > 0 ? "suggestion" : "report",
    title: LOOP_TITLE[kind](today),
    body: answer.text || "(The assistant wrote nothing.)",
    fromName: LOOP_FROM,
    actionIds: answer.actionIds,
  }]);
  return true;
}
