import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getCurrentUser, hiddenTabsOf } from "@/lib/server/auth";
import { NOT_SIGNED_IN } from "@/lib/domain/result";
import { aiStatusFor, apiKeyOf, getAiSettings } from "@/lib/server/ai/access";
import { ask, questionMessages, type AiMessageParam } from "@/lib/server/ai/agent";
import { unreportedActions } from "@/lib/server/ai/actions";
import { toolsFor } from "@/lib/server/ai/tools";
import { AI_DENY_TEXT, AI_MAX_QUESTION, questionContext } from "@/lib/domain/ai";
import { aiPageContext } from "@/lib/domain/aiScreen";
import { getActiveLine } from "@/lib/server/line";
import { reserveChatTurn } from "@/lib/server/ai/chatReservation";
import { factoryDayISO } from "@/lib/domain/dates";
import { chatPlan } from "@/lib/domain/aiAnswer";
import { trimHistory } from "@/lib/domain/aiHistory";

// One question to the AI assistant, answered as a stream of JSON lines:
//   {type:"start", conversationId, title, model}
//   {type:"status", text}   — what it is looking up now
//   {type:"step", id, kind, text, state, ms?, rows?}
//                           — a look-up starting, done or failed
//   {type:"text", delta}    — a piece of the answer
//   {type:"action", action} — an approval card a proposal made (AiActionCard)
//   {type:"done", costUsd, totalMs?, error?}
// The assistant reads and answers; the one change it makes is a card the
// person approves with a tap (lib/server/ai/actions.ts) — what they decided on
// the chat's cards since its last answer goes with the next question. Each question runs on the chat's model and effort, the owner's for
// everyone (AI assistant settings → Models; lib/domain/aiAnswer chatPlan).
// The access and the month's caps are checked before
// anything is spent; the question, the answer and what it cost are kept when
// it ends.

export const dynamic = "force-dynamic";
// a question with several look-ups can take minutes — a Deep one longer;
// The route may run this long, and the agent keeps a minute in
// hand to save the answer (AI_ASK_TIMEOUT_MAX)
export const maxDuration = 800;

/** The largest request read, in bytes and in characters — a question and
 *  the page's context fit well inside. */
const MAX_BODY = 1_000_000;

const fail = (status: number, error: string) => Response.json({ error }, { status });

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return fail(401, NOT_SIGNED_IN);

  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return fail(413, "The request is too large.");
  let body: { conversationId?: unknown; question?: unknown; page?: unknown };
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY) return fail(413, "The request is too large.");
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return fail(400, "Bad request.");
    body = parsed as typeof body;
  } catch {
    return fail(400, "Bad request.");
  }
  const question = typeof body.question === "string" ? body.question.trim() : "";
  if (!question) return fail(400, "Type a question.");
  if (question.length > AI_MAX_QUESTION) return fail(400, `The question is too long (at most ${AI_MAX_QUESTION} characters).`);

  const status = await aiStatusFor(user);
  if (!status.ok) return fail(403, AI_DENY_TEXT[status.reason!]);
  const settings = await getAiSettings();
  const apiKey = apiKeyOf();
  if (!apiKey) return fail(503, "The server has no Claude API key — set ANTHROPIC_API_KEY on the server and restart the app.");

  // the conversation: the person's own, or a new one on today's model
  const wanted = Number(body.conversationId);
  const existing = Number.isInteger(wanted) && wanted > 0
    ? await prisma.aiConversation.findFirst({ where: { id: wanted, userId: user.id }, include: { messages: { orderBy: { id: "asc" } } } })
    : null;
  if (Number.isInteger(wanted) && wanted > 0 && !existing) return fail(404, "That conversation is not there any more.");
  // one question at a time: one still being answered (started inside the
  // route's own time limit) blocks the next, so a burst cannot run past the
  // caps before its cost is counted.
  // the chat's model and effort, the same for everyone (AI assistant settings →
  // Models), with the calls that effort gets
  const { model, effort, maxCalls } = chatPlan({ model: settings.chatModel, effort: settings.chatEffort, maxCalls: settings.maxCalls });
  const reservation = await reserveChatTurn({ userId: user.id, question, model, existing, now: new Date(), runningWindowMs: (maxDuration + 30) * 1000 });
  if (!reservation) return fail(429, "One question at a time — wait for the answer, then ask again.");
  const { usage, conversation } = reservation;
  try {
    // logged before the first call, finished after the last — what the caps
    // and the one-at-a-time rule read
    const now = new Date();
    const hidden = hiddenTabsOf(user);
    const page = aiPageContext(body.page, hidden);
    const [line, decided] = await Promise.all([getActiveLine(), unreportedActions(conversation.id)]);
    const tools = toolsFor({ hidden, actionsPaused: settings.actionsPaused, user });
    // the old look-ups' big results folded (lib/domain/aiHistory) — the chat
    // as kept is not touched
    const kept = (existing?.messages ?? []).map((m) => ({ role: m.role as AiMessageParam["role"], content: m.content as unknown as AiMessageParam["content"] }));
    const history: AiMessageParam[] = trimHistory(kept);
    const context = [questionContext({ askedBy: user.name, now, line }), decided.note].filter(Boolean).join("\n\n");

    const enc = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let open = true;
        const send = (o: object) => {
          if (!open) return;
          try {
            controller.enqueue(enc.encode(`${JSON.stringify(o)}\n`));
          } catch {
            open = false; // the page went away — the answer is still kept
          }
        };
        send({ type: "start", conversationId: conversation.id, title: conversation.title, model });

        const startedAt = Date.now();
        const result = await ask({
          apiKey,
          model,
          // the person's Stop (the connection closed) stops the model too;
          // what was written is kept, and the question's turn is freed
          signal: request.signal,
          timeoutMs: (maxDuration - 60) * 1000,
          effort,
          maxCalls,
          history,
          question: questionMessages(question, context, page),
          tools,
          ctx: { user, hidden, now, todayISO: factoryDayISO(now), conversationId: conversation.id, line, page },
          events: {
            status: (text) => send({ type: "status", text }),
            step: (step) => send({ type: "step", ...step }),
            text: (delta) => send({ type: "text", delta }),
            action: (action) => send({ type: "action", action }),
          },
        }).catch(async () => {
          const error = "The answer could not finish. Reopen the chat and try again.";
          await prisma.aiUsage.update({ where: { id: usage.id }, data: { error, finishedAt: new Date() } }).catch(() => {});
          send({ type: "done", costUsd: 0, totalMs: Date.now() - startedAt, error });
          if (open) controller.close();
          return null;
        });
        if (!result) return;
        // each call priced on its own, at the model that served it; a stopped call counted all the same
        const cost = result.costUsd;
        const keep = result.added;

        let finalError = result.error;
        try {
          await prisma.$transaction([
            ...keep.map((m) =>
              prisma.aiMessage.create({ data: { conversationId: conversation.id, role: m.role, content: m.content as unknown as Prisma.InputJsonValue } }),
            ),
            prisma.aiConversation.update({ where: { id: conversation.id }, data: { updatedAt: new Date() } }),
            // the decisions this question told the assistant are told once — when the
            // context that carried them is kept (a question that failed at once keeps its words alone)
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

        send({ type: "done", costUsd: cost, totalMs: result.totalMs, ...(finalError ? { error: finalError } : {}) });
        if (open) controller.close();
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (e) {
    console.error("AI: could not start the question", e);
    await prisma.aiUsage.update({ where: { id: usage.id }, data: { error: "could not start", finishedAt: new Date() } }).catch(() => {});
    return fail(503, "The question could not start. Try again.");
  }
}
