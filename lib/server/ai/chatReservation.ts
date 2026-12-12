import "server-only";
import type { AiConversation, AiUsage } from "@prisma/client";
import { prisma } from "@/lib/db";
import { conversationTitle, type AiChannel, type AiDeny } from "@/lib/domain/ai";

/** One advisory lock per person, for every AI run they start: it covers the check AND the reservation across tabs and
 *  app instances. */
const lockFor = (tx: { $queryRaw: typeof prisma.$queryRaw }, userId: number) =>
  tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(1095320392::int, ${userId}::int)`;

/** The lock covers the check AND reservation across tabs and app instances. */
export async function reserveChatTurn(o: {
  userId: number; question: string; model: string; existing: Pick<AiConversation, "id" | "title" | "model"> | null;
  now: Date; runningWindowMs: number;
  /** A new conversation's channel (the app's chat unless said). */
  channel?: AiChannel;
}) {
  return prisma.$transaction(async (tx) => {
    await lockFor(tx, o.userId);
    const running = await tx.aiUsage.count({ where: {
      userId: o.userId, finishedAt: null, conversationId: { not: null },
      at: { gte: new Date(o.now.getTime() - o.runningWindowMs) },
    } });
    if (running > 0) return null;
    // the chat goes on with this question's model (each question runs on the model picked for it)
    const conversation = !o.existing
      ? await tx.aiConversation.create({ data: { userId: o.userId, title: conversationTitle(o.question), model: o.model, ...(o.channel && o.channel !== "app" ? { channel: o.channel } : {}) } })
      : o.existing.model === o.model ? o.existing : await tx.aiConversation.update({ where: { id: o.existing.id }, data: { model: o.model } });
    const usage = await tx.aiUsage.create({ data: {
      userId: o.userId, conversationId: conversation.id, model: o.model, question: o.question.slice(0, 500),
    } });
    return { conversation, usage };
  }, { maxWait: 10_000, timeout: 15_000 });
}

/** How long a file read (a paper, a plan, a sheet) may still be running: the longest read route's own limit and a
 *  margin. One left unfinished past it (the app restarted half-way) no longer blocks the next. */
export const READ_RUNNING_WINDOW_MS = (800 + 30) * 1000;

export const READ_BUSY_TEXT = "One AI read at a time: wait for the files being read now, then send these.";

/** A file read's place, taken before anything is spent: one read at a time per person (a read is a usage row with no
 *  conversation), the caps checked again under the same lock — what the person and the plant spent, the reads still
 *  running included — and the read's expected cost written on its row at once, so a burst of reads (this person's or
 *  anyone's) counts it against the caps before it is billed. The route writes the real cost over it when it ends. */
export async function reserveRead(o: {
  userId: number; model: string; question: string;
  /** The read's expected cost, in US dollars, counted until the real one replaces it. */
  reserveUsd: number;
  /** The caps, read now — after the lock, so the reads before this one are counted. */
  check: () => Promise<{ ok: boolean; reason: AiDeny | null }>;
  now?: Date;
}): Promise<{ usage: AiUsage } | { busy: true } | { deny: AiDeny }> {
  const now = o.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    await lockFor(tx, o.userId);
    const running = await tx.aiUsage.count({ where: {
      userId: o.userId, finishedAt: null, conversationId: null,
      at: { gte: new Date(now.getTime() - READ_RUNNING_WINDOW_MS) },
    } });
    if (running > 0) return { busy: true as const };
    const status = await o.check();
    if (!status.ok) return { deny: status.reason ?? "noAccess" };
    const usage = await tx.aiUsage.create({ data: {
      userId: o.userId, model: o.model, question: o.question.slice(0, 500), costUsd: Math.max(0, Math.round(o.reserveUsd * 1e6) / 1e6),
    } });
    return { usage };
  }, { maxWait: 10_000, timeout: 15_000 });
}
