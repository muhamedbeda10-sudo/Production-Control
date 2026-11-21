import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getCurrentUser, hiddenTabsOf } from "@/lib/server/auth";
import { aiStatusFor, apiKeyOf, getAiSettings } from "@/lib/server/ai/access";
import { ask, questionMessages, type AiMessageParam } from "@/lib/server/ai/agent";
import { toolsFor } from "@/lib/server/ai/tools";
import { AI_DENY_TEXT, AI_MAX_QUESTION, costUsd, questionContext } from "@/lib/domain/ai";
import { aiPageContext } from "@/lib/domain/aiScreen";
import { getActiveLine } from "@/lib/server/line";
import { pageLineOf } from "@/lib/domain/planningDashboard";
import { reserveChatTurn } from "@/lib/server/ai/chatReservation";
import { factoryDayISO } from "@/lib/domain/dates";
import type { WorkingScenario } from "@/lib/server/ai/tools/types";
import { chatPlan } from "@/lib/domain/aiAnswer";
import { sendableToday, trimHistory } from "@/lib/domain/aiHistory";

// One question to the AI assistant, answered as a stream of JSON lines:
//   {type:"start", conversationId, title, model}
//   {type:"status", text}   — what it is looking up now
//   {type:"step", id, kind, text, state, ms?, rows?}
//                           — a look-up starting, done or failed
//   {type:"text", delta}    — a piece of the answer
//   {type:"done", costUsd, totalMs?, error?}
// The assistant only reads and answers: its tools read, and it changes
// nothing. Each question runs on the chat's model and effort, the owner's for
// everyone (AI assistant settings → Models; lib/domain/aiAnswer chatPlan).
// The chat's working what-if (keep_scenario) is read off the conversation
// and handed to the tools. The access and the month's caps are checked before
// anything is spent; the question, the answer and what it cost are kept when
// it ends.

export const dynamic = "force-dynamic";
// a question with several look-ups can take minutes — a Deep one longer;
// Vercel's Fluid compute allows this much, and the agent keeps a minute in
// hand to save the answer (AI_ASK_TIMEOUT_MAX)
export const maxDuration = 800;

/** The largest request read, in bytes and in characters — a question and
 *  the page's context fit well inside. */
const MAX_BODY = 1_000_000;

const fail = (status: number, error: string) => Response.json({ error }, { status });

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return fail(401, "You are not logged in — refresh the page.");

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
    const line = await getActiveLine();
    const tools = toolsFor({ hidden });
    // the old look-ups' big results folded, and a chat from before the
    // assistant became a chat that only answers sent as its words alone
    // (lib/domain/aiHistory) — the chat as kept is not touched
    const kept = (existing?.messages ?? []).map((m) => ({ role: m.role as AiMessageParam["role"], content: m.content as unknown as AiMessageParam["content"] }));
    const history: AiMessageParam[] = trimHistory(sendableToday(kept, new Set(tools.map((t) => t.name))));
    // the what-if this chat is working on (read against today's jobs only
    // where a tool starts from it) — none for someone the what-ifs are closed to
    const working: WorkingScenario = { scenario: hidden.has("simulate") ? null : (existing?.scenario ?? null) };
    const context = questionContext({
      askedBy: user.name,
      now,
      workingScenario: working.scenario !== null,
      // a plant dashboard shows both lines (or Planning one line's scope), whatever line the person's screens open on
      line: pageLineOf(page) ?? line,
    });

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
          ctx: { user, hidden, now, todayISO: factoryDayISO(now), conversationId: conversation.id, working, line, page },
          events: {
            status: (text) => send({ type: "status", text }),
            step: (step) => send({ type: "step", ...step }),
            text: (delta) => send({ type: "text", delta }),
          },
        }).catch(async () => {
          const error = "The answer could not finish. Reopen the chat and try again.";
          await prisma.aiUsage.update({ where: { id: usage.id }, data: { error, finishedAt: new Date() } }).catch(() => {});
          send({ type: "done", costUsd: 0, totalMs: Date.now() - startedAt, error });
          if (open) controller.close();
          return null;
        });
        if (!result) return;
        const cost = costUsd(model, result.tokens);
        const keep = result.added;

        let finalError = result.error;
        try {
          await prisma.$transaction([
            ...keep.map((m) =>
              prisma.aiMessage.create({ data: { conversationId: conversation.id, role: m.role, content: m.content as unknown as Prisma.InputJsonValue } }),
            ),
            prisma.aiConversation.update({ where: { id: conversation.id }, data: { updatedAt: new Date() } }),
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
