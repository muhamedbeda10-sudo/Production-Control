import "server-only";
import type { AiJob, Prisma, User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { effectiveUser, hiddenTabsOf } from "@/lib/server/auth";
import { aiActor } from "@/lib/domain/aiActor";
import { aiStatusFor, apiKeyOf, getAiSettings } from "@/lib/server/ai/access";
import { ask, questionMessages, type AiMessageParam } from "@/lib/server/ai/agent";
import { toolsFor } from "@/lib/server/ai/tools";
import { plantContext } from "@/lib/server/ai/playbook";
import { chatSheets } from "@/lib/server/ai/files";
import { deliverToInbox } from "@/lib/server/inbox";
import { ownLine, withLine } from "@/lib/server/line";
import { AI_DENY_TEXT, AI_AREA_LABEL, costUsd, factoryClockText, type AiDeny } from "@/lib/domain/ai";
import type { AiArea } from "@/lib/domain/aiActions";
import { compactHistory } from "@/lib/domain/aiHistory";
import { JOB_LIMITS, cleanJobInput, jobContext, legBudgetMs, legQuestion, maxAttempts, readLegAnswer, type AiJobView, type JobStatus } from "@/lib/domain/aiJobs";
import { factoryDayISO } from "@/lib/domain/dates";
import type { ProductLine } from "@/lib/domain/lines";

// Background jobs (lib/domain/aiJobs.ts): queued from a chat, run on the
// automations' tick in legs — each leg one ask() carrying the job's own
// conversation — and delivered to the inbox when the job says it is done,
// or when its legs run out. A job runs as its owner, with their permissions
// and their month's allowance, like a question; what it prepares waits in
// their inbox for approval. A leg cut short or refused by the API is tried
// again at the next tick, a few times; a cap that lifts by itself (today's
// allowance) only makes the job wait.

const LOCK_MS = 10 * 60_000;
/** How long a job waits when its owner's allowance is spent for the day. */
const WAIT_MS = 30 * 60_000;
/** The denials that lift by themselves — the job waits; the others stop it. */
const WAITS_ON: readonly AiDeny[] = ["userDayCap", "plantDayCap"];

function viewOf(j: AiJob): AiJobView {
  return { id: j.id, title: j.title, status: j.status as JobStatus, legs: j.legs, createdAt: j.createdAt.toISOString(), finishedAt: j.finishedAt?.toISOString() ?? null, costUsd: j.costUsd, error: j.error };
}

/** The person's jobs, newest first. */
export async function jobsFor(userId: number, take = 20): Promise<AiJobView[]> {
  const rows = await prisma.aiJob.findMany({ where: { userId }, orderBy: { id: "desc" }, take });
  return rows.map(viewOf);
}

/** Queue a job for the person — the next tick starts it. The count and the
 *  row go together, so two calls at once cannot pass the limit. */
export async function startJobFor(user: User, i: { title: unknown; instruction: unknown; line?: ProductLine; /** The chat it is queued from — its attached sheets stay readable. */ conversationId?: number | null }): Promise<{ ok: true; job: AiJobView } | { ok: false; error: string }> {
  const clean = cleanJobInput(i);
  if ("error" in clean) return { ok: false, error: clean.error };
  return prisma.$transaction(async (tx) => {
    const open = await tx.aiJob.count({ where: { userId: user.id, status: { in: ["queued", "running"] } } });
    if (open >= JOB_LIMITS.open) return { ok: false as const, error: `That is ${JOB_LIMITS.open} jobs queued or running already — wait for one to finish, or cancel one.` };
    const job = await tx.aiJob.create({ data: { userId: user.id, title: clean.title, instruction: clean.instruction, line: i.line ?? null, conversationId: i.conversationId ?? null } });
    return { ok: true as const, job: viewOf(job) };
  });
}

/** Cancel one of the person's own open jobs — a running leg finishes its
 *  call, but nothing of it is kept or sent. */
export async function cancelJobFor(userId: number, id: number): Promise<{ ok: true; job: AiJobView } | { ok: false; error: string }> {
  const r = await prisma.aiJob.updateMany({ where: { id, userId, status: { in: ["queued", "running"] } }, data: { status: "cancelled", finishedAt: new Date() } });
  if (r.count === 0) return { ok: false, error: `Job #${id} is not one of the person's own still to run.` };
  return { ok: true, job: viewOf((await prisma.aiJob.findUnique({ where: { id } }))!) };
}

/** The jobs still to run — what tells a page to keep ticking. */
export async function openJobCount(): Promise<number> {
  return prisma.aiJob.count({ where: { status: { in: ["queued", "running"] } } });
}

/** Finished jobs older than their keep go. */
export async function pruneJobs(now: Date): Promise<void> {
  await prisma.aiJob.deleteMany({ where: { status: { notIn: ["queued", "running"] }, finishedAt: { lt: new Date(now.getTime() - JOB_LIMITS.keepDays * 86_400_000) } } });
}

/** Run the legs the tick has room for — at most `max` — oldest job first,
 *  one leg per job, so several people's jobs move together. Only the queue
 *  is read up front; a job's row, its conversation with it, once it is claimed. */
export async function runDueJobs(o: { now: Date; deadline: number; max?: number }): Promise<{ legs: number }> {
  const due = await prisma.aiJob.findMany({
    where: { status: { in: ["queued", "running"] }, OR: [{ lockedUntil: null }, { lockedUntil: { lt: o.now } }] },
    orderBy: { id: "asc" },
    select: { id: true, status: true, startedAt: true },
    take: 10,
  });
  let legs = 0;
  for (const j of due) {
    if (legs >= (o.max ?? due.length)) break;
    const budget = legBudgetMs(Date.now(), o.deadline);
    if (budget === 0) break;
    const claim = await prisma.aiJob.updateMany({
      where: { id: j.id, status: j.status, OR: [{ lockedUntil: null }, { lockedUntil: { lt: new Date() } }] },
      data: { lockedUntil: new Date(Date.now() + LOCK_MS), status: "running", startedAt: j.startedAt ?? new Date(), attempts: { increment: 1 } },
    });
    if (claim.count === 0) continue;
    const job = await prisma.aiJob.findUnique({ where: { id: j.id } });
    if (!job || job.status !== "running") continue;
    try {
      await runLeg(job, budget);
      legs++;
    } catch (e) {
      console.error(`job ${j.id} failed`, e);
      await finish(job, { error: e instanceof Error ? e.message : String(e) }).catch(() => {});
    }
  }
  return { legs };
}

/** One leg of a job: the next ask on its conversation, kept; delivered when done. */
async function runLeg(j: AiJob, budgetMs: number): Promise<void> {
  // a leg that never came back (the function cut off mid-call) is tried again, within reason
  if (j.attempts > maxAttempts()) return finish(j, { error: `Stopped after ${j.attempts} tries — a leg kept being cut off.` });
  const ownerRow = await prisma.user.findUnique({ where: { id: j.userId } });
  if (!ownerRow || !ownerRow.active) return finish(j, { error: "The account is no longer active." });
  // the person's rights less those the owner kept the assistant off
  const owner = aiActor(effectiveUser(ownerRow));
  const status = await aiStatusFor(owner);
  if (!status.ok) {
    const reason = status.reason!;
    // today's allowance spent: the job waits for tomorrow's; anything else stops it
    if (WAITS_ON.includes(reason)) {
      await prisma.aiJob.update({ where: { id: j.id }, data: { lockedUntil: new Date(Date.now() + WAIT_MS), attempts: { decrement: 1 } } });
      return;
    }
    return finish(j, { error: `The assistant is not available to ${owner.name}: ${AI_DENY_TEXT[reason]}` }, owner);
  }
  const settings = await getAiSettings();
  const apiKey = apiKeyOf(settings);
  if (!apiKey) return finish(j, { error: "The stored Claude API key cannot be read — the owner enters it again on AI assistant settings." }, owner);

  const leg = j.legs + 1;
  const last = leg >= JOB_LIMITS.legs;
  const now = new Date();
  const hidden = hiddenTabsOf(owner);
  // the chat it was queued from: the sheets attached there are the job's to read
  const chatId = j.conversationId ?? null;
  const tools = toolsFor(owner, { hidden, actionsPaused: settings.actionsPaused, unattended: true, chatFiles: chatId !== null });
  const files = chatId !== null ? await chatSheets(owner.id, chatId, now) : [];
  const areas = [...new Set(tools.flatMap((t) => (t.kind === "write" ? [t.area] : [])))] as AiArea[];
  const context = jobContext({ title: j.title, owner: owner.name, leg, legs: JOB_LIMITS.legs, now, areas: areas.map((a) => AI_AREA_LABEL[a]), clock: factoryClockText, files });
  const history = compactHistory((j.history as unknown as AiMessageParam[]) ?? []);
  // the job's own line (the chat it came from), else the owner's — never the ticking request's
  const line: ProductLine = j.line === "TR" || j.line === "LV" ? j.line : ownLine(owner);
  const usage = await prisma.aiUsage.create({ data: { userId: owner.id, model: settings.autoModel, question: `Job: ${j.title}`.slice(0, 500) } });
  const fileIds: number[] = [];
  const actionIds: number[] = [];
  const { playbook, stores } = await plantContext();
  const answer = await withLine(line, () => ask({
    apiKey,
    model: settings.autoModel,
    effort: settings.autoEffort,
    history,
    question: questionMessages(legQuestion({ instruction: j.instruction, leg, last }), context),
    tools,
    ctx: { user: owner, hidden, now, todayISO: factoryDayISO(now), conversationId: null, automationId: null, jobId: j.id, filesChatId: chatId, line },
    settings,
    playbook,
    stores,
    events: { status: () => {}, text: () => {}, action: (v) => actionIds.push(v.id), file: (id) => fileIds.push(id) },
    via: "automation",
    // every change waits for the person: nobody is watching
    allowAuto: false,
    maxCalls: settings.maxCalls,
    timeoutMs: budgetMs,
  }));
  const cost = costUsd(settings.autoModel, answer.tokens);
  await prisma.aiUsage.update({
    where: { id: usage.id },
    data: { calls: answer.calls, queries: answer.queries, ...answer.tokens, costUsd: cost, error: answer.error?.slice(0, 1000) ?? null, firstTokenMs: answer.firstTokenMs, totalMs: answer.totalMs, finishedAt: new Date() },
  });
  // cancelled while the leg ran: nothing of it is kept
  const current = await prisma.aiJob.findUnique({ where: { id: j.id }, select: { status: true } });
  if (current?.status !== "running") return;
  if (answer.error) {
    // a leg cut short or refused: tried again at the next tick, a few times
    const failures = j.failures + 1;
    if (failures < JOB_LIMITS.failures) {
      await prisma.aiJob.update({ where: { id: j.id }, data: { failures, costUsd: { increment: cost }, lockedUntil: null } });
      return;
    }
    return finish(j, { error: `Leg ${leg} failed ${failures} times — last: ${answer.error}`, cost }, owner);
  }

  const read = readLegAnswer(answer.text);
  const kept = [...history, ...answer.added] as unknown as Prisma.InputJsonValue;
  const allFiles = [...j.fileIds, ...fileIds];
  const allActions = [...j.actionIds, ...actionIds];
  if (!read.done && !last) {
    await prisma.aiJob.update({ where: { id: j.id }, data: { legs: leg, failures: 0, history: kept, fileIds: allFiles, actionIds: allActions, costUsd: { increment: cost }, lockedUntil: null } });
    return;
  }
  const body = read.text || "(The job wrote nothing.)";
  const [inboxId] = await deliverToInbox([{
    userId: owner.id, kind: allActions.length > 0 ? "suggestion" : "report", title: j.title, body, fromName: "Background job",
    fileIds: allFiles, actionIds: allActions,
  }]);
  await prisma.aiJob.update({ where: { id: j.id }, data: { legs: leg, failures: 0, history: kept, fileIds: allFiles, actionIds: allActions, costUsd: { increment: cost }, lockedUntil: null, status: "done", finishedAt: new Date(), inboxId: inboxId ?? null } });
}

/** End a job — failed — and tell its owner. */
async function finish(j: Pick<AiJob, "id" | "userId" | "title">, o: { error: string; cost?: number }, owner?: User): Promise<void> {
  await prisma.aiJob.update({ where: { id: j.id }, data: { status: "failed", error: o.error.slice(0, 1000), finishedAt: new Date(), lockedUntil: null, ...(o.cost ? { costUsd: { increment: o.cost } } : {}) } });
  const to = owner ?? (await prisma.user.findUnique({ where: { id: j.userId } }));
  if (!to) return;
  await deliverToInbox([{ userId: to.id, kind: "message", title: `Job stopped: ${j.title}`, body: `Your background job **${j.title}** stopped: ${o.error}`, fromName: "Background job" }]).catch((e) => console.error("job: could not say it stopped", e));
}
