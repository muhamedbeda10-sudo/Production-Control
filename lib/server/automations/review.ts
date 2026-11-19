import "server-only";
import type { AiSettings, User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { effectiveUser, hasPerm } from "@/lib/server/auth";
import { getAiSettings } from "@/lib/server/ai/access";
import { deliverToInbox } from "@/lib/server/inbox";
import { offDays } from "./store";
import { askUnattended, onceToday } from "./unattended";
import { reviewContext, reviewQuestion } from "@/lib/domain/ai";
import { factoryClockHHMM, factoryDayISO } from "@/lib/domain/dates";

// The morning review ("AI — daily review and suggestions", ticked per person
// by the owner): once every working day, from the owner's time on the factory clock (reviewAt),
// the assistant looks at the plant from that person's side and sends their
// inbox what matters today — each fix it can make prepared as a change that
// waits for their approval (never one that runs by itself). It runs as them,
// with their permissions and their month's allowance, like a question
// (unattended.ts).

export const REVIEW_KEY = "ai.suggestions";
/** The person's day already reviewed — a server-side mark, not a preference
 *  anyone sets. */
const REVIEWED_ON = "ai:reviewedOn";

/** Today's reviews that are due, until the deadline. The number run. */
export async function runDailyReviews(o: { now: Date; deadline: number }): Promise<number> {
  const today = factoryDayISO(o.now);
  const s = await getAiSettings();
  if (s.reviewPaused) return 0;
  if ((await offDays(o.now))(today) || factoryClockHHMM(o.now) < s.reviewAt) return 0;
  // the key is a CSV entry: a contains() narrows, hasPerm decides
  const candidates = await prisma.user.findMany({ where: { active: true, perms: { contains: REVIEW_KEY } } });
  let ran = 0;
  for (const row of candidates) {
    if (Date.now() > o.deadline) break;
    const user = effectiveUser(row);
    if (!hasPerm(user, REVIEW_KEY)) continue;
    try {
      if (await onceToday(user, REVIEWED_ON, today, () => reviewFor(user, o.now, s))) ran++;
    } catch (e) {
      console.error(`review: ${user.name} failed`, e);
    }
  }
  return ran;
}

/** One person's review: the assistant, as them, and what it says and
 *  prepares into their inbox — true when it went out. Skipped quietly when
 *  the assistant is not available to them. */
async function reviewFor(user: User, now: Date, settings: AiSettings): Promise<boolean> {
  const answer = await askUnattended(user, now, settings, {
    label: "Morning review",
    question: (language) => reviewQuestion(user.name, language),
    context: (may) => reviewContext({ name: user.name, now, ...may }),
  });
  if (!answer) return false;
  await deliverToInbox([{
    userId: user.id,
    kind: "suggestion",
    title: `Today's review — ${factoryDayISO(now)}`,
    body: answer.text || "Nothing needs your attention this morning.",
    fromName: "The assistant's morning review",
    actionIds: answer.actionIds,
  }]);
  return true;
}
