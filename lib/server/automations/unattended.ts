import "server-only";
import type { User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { hasPerm, hiddenTabsOf } from "@/lib/server/auth";
import { aiActor } from "@/lib/domain/aiActor";
import type { AiSettings } from "@prisma/client";
import { aiStatusFor, apiKeyOf } from "@/lib/server/ai/access";
import { ask, questionMessages } from "@/lib/server/ai/agent";
import { toolsFor } from "@/lib/server/ai/tools";
import { plantContext } from "@/lib/server/ai/playbook";
import { ownLine, withLine } from "@/lib/server/line";
import { costUsd, writesArabic } from "@/lib/domain/ai";
import { AI_DELETE_KEY, type AiArea } from "@/lib/domain/aiActions";
import { factoryDayISO } from "@/lib/domain/dates";

// The assistant run as a person with nobody watching — the morning review
// (review.ts) and the owner's daily planning loop (dailyLoop.ts) are two
// uses of this: once a day each, as the person with their permissions and
// allowance and on their line, every change prepared and waiting for their
// approval (never one that runs by itself), the answer for their inbox.

/** Take today's run of a daily thing for one person — a mark on their
 *  account under `key` — false when another tick has it. */
export async function claimToday(userId: number, key: string, today: string): Promise<boolean> {
  const moved = await prisma.userPref.updateMany({ where: { userId, key, NOT: { value: today } }, data: { value: today } });
  if (moved.count === 1) return true;
  try {
    await prisma.userPref.create({ data: { userId, key, value: today } });
    return true;
  } catch {
    // there already, with today on it: done, or being done
    return false;
  }
}

/** Give today's claim back — a run that broke before it did anything is
 *  tried again at the next tick. */
export async function releaseToday(userId: number, key: string, today: string): Promise<void> {
  await prisma.userPref.updateMany({ where: { userId, key, value: today }, data: { value: "" } });
}

/** Run `fn` once today for a person, as them on their own line: false when
 *  the day is done or being done by another tick, or when `fn` says it did
 *  nothing. A throw gives the day back and is rethrown. The done-check
 *  before the claim keeps a finished day to one read per tick. */
export async function onceToday(user: User, key: string, today: string, fn: () => Promise<boolean>): Promise<boolean> {
  const done = await prisma.userPref.findUnique({ where: { userId_key: { userId: user.id, key } }, select: { value: true } });
  if (done?.value === today) return false;
  if (!(await claimToday(user.id, key, today))) return false;
  try {
    return await withLine(ownLine(user), fn);
  } catch (e) {
    await releaseToday(user.id, key, today).catch(() => {});
    throw e;
  }
}

/** The language the person asks the assistant in — their latest question's. */
export async function languageOf(userId: number): Promise<"Arabic" | "English"> {
  const last = await prisma.aiUsage.findFirst({ where: { userId, conversationId: { not: null } }, orderBy: { id: "desc" }, select: { question: true } });
  return last && !writesArabic(last.question) ? "English" : "Arabic";
}

export interface UnattendedAnswer {
  text: string;
  /** The changes it prepared, each waiting for the person's approval. */
  actionIds: number[];
}

/** One unattended run of the assistant as `user`: the question and its
 *  context built from what they may change and the language they write in,
 *  its usage on their account. Null when the assistant is not available to
 *  them (switched off, their month's allowance spent) or the answer failed. */
export async function askUnattended(user: User, now: Date, settings: AiSettings, o: {
  /** What the usage row says it was. */
  label: string;
  question: (language: "Arabic" | "English") => string;
  context: (may: { areas: AiArea[]; canDelete: boolean }) => string;
}): Promise<UnattendedAnswer | null> {
  // the person's rights less those the owner kept the assistant off
  user = aiActor(user);
  const status = await aiStatusFor(user);
  if (!status.ok) return null;
  const apiKey = apiKeyOf(settings);
  if (!apiKey) return null;
  const hidden = hiddenTabsOf(user);
  const tools = toolsFor(user, { hidden, actionsPaused: settings.actionsPaused, unattended: true, files: false });
  const areas = [...new Set(tools.flatMap((t) => (t.kind === "write" ? [t.area] : [])))] as AiArea[];
  const usage = await prisma.aiUsage.create({ data: { userId: user.id, model: settings.autoModel, question: o.label } });
  const actionIds: number[] = [];
  const answer = await ask({
    apiKey,
    model: settings.autoModel,
    effort: settings.autoEffort,
    history: [],
    question: questionMessages(o.question(await languageOf(user.id)), o.context({ areas, canDelete: hasPerm(user, AI_DELETE_KEY) })),
    tools,
    ctx: { user, hidden, now, todayISO: factoryDayISO(now), conversationId: null, automationId: null },
    settings,
    ...(await plantContext()),
    events: { status: () => {}, text: () => {}, action: (v) => actionIds.push(v.id) },
    via: "automation",
    // every change is asked, never done: nobody is watching
    allowAuto: false,
    maxCalls: settings.maxCalls,
  });
  await prisma.aiUsage.update({
    where: { id: usage.id },
    data: { calls: answer.calls, queries: answer.queries, ...answer.tokens, costUsd: costUsd(settings.autoModel, answer.tokens), error: answer.error?.slice(0, 1000) ?? null, firstTokenMs: answer.firstTokenMs, totalMs: answer.totalMs, finishedAt: new Date() },
  });
  if (answer.error) return null;
  return { text: answer.text.trim(), actionIds };
}
