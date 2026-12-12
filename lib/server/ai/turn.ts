import "server-only";
import type { AiConversation, AiMessage, AiUsage, Prisma, User } from "@prisma/client";
import type Anthropic from "@anthropic-ai/sdk";
import { prisma } from "@/lib/db";
import { hiddenTabsOf } from "@/lib/server/auth";
import { aiStatusFor, apiKeyOf, getAiSettings } from "@/lib/server/ai/access";
import { ask, questionMessages, type AiMessageParam, type AskEvents } from "@/lib/server/ai/agent";
import { unreportedActions } from "@/lib/server/ai/actions";
import { toolsFor } from "@/lib/server/ai/tools";
import { reserveChatTurn } from "@/lib/server/ai/chatReservation";
import { AI_DENY_TEXT, AI_MAX_QUESTION, questionContext, type AiChannel } from "@/lib/domain/ai";
import type { AiPageContext } from "@/lib/domain/aiScreen";
import { getActiveLine } from "@/lib/server/line";
import { factoryDayISO } from "@/lib/domain/dates";
import { chatPlan } from "@/lib/domain/aiAnswer";
import { trimHistory } from "@/lib/domain/aiHistory";

type ContentBlockParam = Anthropic.Beta.Messages.BetaContentBlockParam;

// One question to the assistant, whatever it came through (ADR 0062): the app's chat streams it
// (app/api/ai/chat/route.ts), WhatsApp collects it (lib/server/whatsapp/inbound.ts). Both open the turn here — the
// access and the month's caps checked before anything is spent, one question at a time per person — and run it here:
// the same tools as that person, the same context, and the question, the answer and what it cost kept when it ends.

/** The route's limit for one question, in seconds; the agent keeps a minute in hand to save the answer. */
export const TURN_MAX_SECONDS = 800;

export type TurnRefusal = { ok: false; status: number; error: string };

export interface OpenTurn {
  ok: true;
  user: User;
  conversation: Pick<AiConversation, "id" | "title" | "model">;
  usage: Pick<AiUsage, "id">;
  /** The chat as kept before this question. */
  earlier: Pick<AiMessage, "role" | "content">[];
  model: string;
  effort: string;
  maxCalls: number;
  apiKey: string;
  actionsPaused: boolean;
}

/** A question's place, taken before anything is spent: the person may ask, the conversation is theirs (or a new one
 *  on this channel), and no other question of theirs is being answered. */
export async function openTurn(o: { user: User; conversationId?: number | null; question: string; channel?: AiChannel }): Promise<OpenTurn | TurnRefusal> {
  const fail = (status: number, error: string): TurnRefusal => ({ ok: false, status, error });
  const question = o.question.trim();
  if (!question) return fail(400, "Type a question.");
  if (question.length > AI_MAX_QUESTION) return fail(400, `The question is too long (at most ${AI_MAX_QUESTION} characters).`);
  const status = await aiStatusFor(o.user);
  if (!status.ok) return fail(403, AI_DENY_TEXT[status.reason!]);
  const settings = await getAiSettings();
  const apiKey = apiKeyOf();
  if (!apiKey) return fail(503, "The server has no Claude API key — set ANTHROPIC_API_KEY on the server and restart the app.");
  const wanted = o.conversationId ?? 0;
  const existing = Number.isInteger(wanted) && wanted > 0
    ? await prisma.aiConversation.findFirst({ where: { id: wanted, userId: o.user.id }, include: { messages: { orderBy: { id: "asc" } } } })
    : null;
  if (Number.isInteger(wanted) && wanted > 0 && !existing) return fail(404, "That conversation is not there any more.");
  // the chat's model and effort, the same for everyone (AI assistant settings → Models), with the calls that effort gets
  const { model, effort, maxCalls } = chatPlan({ model: settings.chatModel, effort: settings.chatEffort, maxCalls: settings.maxCalls });
  // one question at a time: one still being answered (started inside the route's own time limit) blocks the next,
  // so a burst cannot run past the caps before its cost is counted
  const reservation = await reserveChatTurn({ userId: o.user.id, question, model, existing, now: new Date(), runningWindowMs: (TURN_MAX_SECONDS + 30) * 1000, channel: o.channel });
  if (!reservation) return fail(429, "One question at a time — wait for the answer, then ask again.");
  return {
    ok: true, user: o.user, conversation: reservation.conversation, usage: reservation.usage, earlier: existing?.messages ?? [],
    model, effort, maxCalls, apiKey, actionsPaused: settings.actionsPaused,
  };
}

/** A photo sent with the question (kept as the chat's AiFile): the model sees it with this question only; what is
 *  kept of the chat names it instead, so the kept chat never carries the picture again. */
export interface TurnImage {
  fileId: number;
  mediaType: "image/jpeg" | "image/png" | "image/webp" | "image/gif";
  base64: string;
}

export interface TurnOutcome {
  costUsd: number;
  totalMs: number;
  /** What the person is told went wrong, when it did. */
  error?: string;
  /** The answer's words. */
  text: string;
}

/** The kept chat's messages with each photo named in place of its bytes. */
export function withoutImages<T extends { content: ContentBlockParam[] | string }>(messages: T[], images: readonly TurnImage[]): T[] {
  if (images.length === 0) return messages;
  let n = 0;
  return messages.map((m) => {
    if (!Array.isArray(m.content) || !m.content.some((b) => b.type === "image")) return m;
    return { ...m, content: m.content.map((b): ContentBlockParam => (b.type === "image" ? { type: "text", text: `[photo sent with this question: file #${images[n++]?.fileId ?? "?"}]` } : b)) };
  });
}

interface TurnAsk {
  question: string;
  page?: AiPageContext | null;
  /** A line about the channel for the model (how to shape the answer), after the app's context. */
  channelNote?: string;
  images?: readonly TurnImage[];
}

/** An opened turn made ready to answer: the question with the app's context (and what the person decided on this
 *  chat's cards since the assistant last heard), the tools this person may use. May throw: the caller then gives the
 *  turn back (`abandonTurn`) before anything is spent. */
export async function prepareTurn(turn: OpenTurn, o: TurnAsk) {
  const { user, conversation } = turn;
  const now = new Date();
  const hidden = hiddenTabsOf(user);
  const [line, decided] = await Promise.all([getActiveLine(), unreportedActions(conversation.id)]);
  const tools = toolsFor({ hidden, actionsPaused: turn.actionsPaused, user });
  // the old look-ups' big results folded (lib/domain/aiHistory) — the chat as kept is not touched
  const kept = turn.earlier.map((m) => ({ role: m.role as AiMessageParam["role"], content: m.content as unknown as AiMessageParam["content"] }));
  const history: AiMessageParam[] = trimHistory(kept);
  const context = [questionContext({ askedBy: user.name, now, line }), decided.note, o.channelNote].filter(Boolean).join("\n\n");
  const question = questionMessages(o.question.trim(), context, o.page);
  const images = o.images ?? [];
  if (images.length > 0 && Array.isArray(question[0].content)) {
    question[0] = { ...question[0], content: [...images.map((i): ContentBlockParam => ({ type: "image", source: { type: "base64", media_type: i.mediaType, data: i.base64 } })), ...question[0].content] };
  }
  return { turn, now, hidden, line, decided, tools, history, question, images, page: o.page ?? null };
}

/** A turn that could not start: its place is given back, nothing spent. */
export async function abandonTurn(turn: Pick<OpenTurn, "usage">, e: unknown): Promise<void> {
  console.error("AI: could not start the question", e);
  await prisma.aiUsage.update({ where: { id: turn.usage.id }, data: { error: "could not start", finishedAt: new Date() } }).catch(() => {});
}

/** Answer a prepared turn, and keep the question, the answer and what it cost. Never throws: a failure is its
 *  outcome's error. */
export async function answerTurn(p: Awaited<ReturnType<typeof prepareTurn>>, o: { events: AskEvents; signal?: AbortSignal }): Promise<TurnOutcome> {
  const { turn, decided } = p;
  const { user, conversation, usage } = turn;
  const startedAt = Date.now();
  const result = await ask({
    apiKey: turn.apiKey,
    model: turn.model,
    // the person's Stop (the connection closed) stops the model too; what was written is kept, and the question's turn is freed
    signal: o.signal,
    timeoutMs: (TURN_MAX_SECONDS - 60) * 1000,
    effort: turn.effort,
    maxCalls: turn.maxCalls,
    history: p.history,
    question: p.question,
    tools: p.tools,
    ctx: { user, hidden: p.hidden, now: p.now, todayISO: factoryDayISO(p.now), conversationId: conversation.id, line: p.line, page: p.page },
    events: o.events,
  }).catch(async () => {
    await prisma.aiUsage.update({ where: { id: usage.id }, data: { error: NOT_FINISHED, finishedAt: new Date() } }).catch(() => {});
    return null;
  });
  if (!result) return { costUsd: 0, totalMs: Date.now() - startedAt, error: NOT_FINISHED, text: "" };
  // each call priced on its own, at the model that served it; a stopped call counted all the same
  const cost = result.costUsd;
  const keep = withoutImages(result.added, p.images);
  let finalError = result.error;
  try {
    await prisma.$transaction([
      ...keep.map((m) => prisma.aiMessage.create({ data: { conversationId: conversation.id, role: m.role, content: m.content as unknown as Prisma.InputJsonValue } })),
      prisma.aiConversation.update({ where: { id: conversation.id }, data: { updatedAt: new Date() } }),
      // the decisions this question told the assistant are told once — when the context that carried them is kept
      // (a question that failed at once keeps its words alone)
      ...(decided.ids.length > 0 && keep.some((m) => m.role === "system") ? [prisma.aiAction.updateMany({ where: { id: { in: decided.ids } }, data: { reportedAt: new Date() } })] : []),
      prisma.aiUsage.update({
        where: { id: usage.id },
        data: { calls: result.calls, queries: result.queries, ...result.tokens, costUsd: cost, error: result.error?.slice(0, 1000) ?? null, firstTokenMs: result.firstTokenMs, totalMs: result.totalMs, finishedAt: new Date() },
      }),
    ]);
  } catch (e) {
    console.error("AI: could not keep the conversation", e);
    finalError = "This answer could not be saved. Keep a copy before sending the question again.";
    await prisma.aiUsage.update({ where: { id: usage.id }, data: { costUsd: cost, error: "could not be saved", finishedAt: new Date() } }).catch(() => {});
  }
  return { costUsd: cost, totalMs: result.totalMs, text: result.text, ...(finalError ? { error: finalError } : {}) };
}

const NOT_FINISHED = "The answer could not finish. Reopen the chat and try again.";
