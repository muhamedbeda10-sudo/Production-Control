import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { BLOCKS, TALK_DAYS, TITLE_MOST, WHY_SAID, type AskState, type AssistantAnswer, type Why } from "@/lib/domain/assistant/answer";
import { ASSISTANT_EFFORT, ASSISTANT_MODEL } from "@/lib/domain/assistant/money";
import { PICKED_MOST } from "@/lib/domain/assistant/places";
import { cutTo, whole } from "@/lib/domain/assistant/words";
import { UserError } from "@/lib/server/errors";
import type { CardShown } from "@/lib/domain/assistant/changes";
import { answer, stopNow } from "./asker";
import { cardsOf } from "./cards";
import { filesOf, keptFiles } from "./papers";
import { monthOf } from "./month";
import { relay, type Provider } from "./provider";

// The talks of one account with the assistant (ADR 0142): theirs alone, listed, named, pinned and removed by them.

const LISTED_MOST = 200, TURNS_MOST = 100;
/** A question that did not move for this long was lost with its server (it moves every half minute). */
const LOST_MS = 180_000;
const GONE = "This conversation is not there any more.";

export interface AskShown { id: number; question: string; /** The names of the files sent with it. */ files: string[]; more: boolean; state: AskState; doing: string; why: Why | null; error: string; answer: AssistantAnswer | null; /** The changes it prepared, as they stand now. */ cards: CardShown[]; at: string }
export interface TalkShown { id: number; title: string; pinned: boolean; at: string; busy: boolean }

type AskRow = Prisma.AssistantAskGetPayload<object>;
const shown = (a: AskRow): AskShown => ({
  id: a.id, question: a.question, files: keptFiles(a.files).map((f) => f.name), more: a.detailed, state: a.state as AskState, doing: a.doing,
  why: (a.why || null) as Why | null, error: a.why ? WHY_SAID[a.why as Why] ?? WHY_SAID.fault : "",
  answer: a.answer as unknown as AssistantAnswer | null, cards: [], at: a.createdAt.toISOString(),
});
/** Several with the cards under them. */
async function withCards(userId: number, asks: readonly AskShown[]): Promise<AskShown[]> {
  const cards = await cardsOf(userId, asks.flatMap((a) => a.answer?.cards ?? []));
  return asks.map((a) => ({ ...a, cards: (a.answer?.cards ?? []).flatMap((id) => cards.get(id) ?? []) }));
}

const closeLost = (userId: number, now: Date) => prisma.assistantAsk.updateMany({
  where: { state: "working", seenAt: { lt: new Date(now.getTime() - LOST_MS) }, talk: { userId } }, data: { state: "failed", why: "fault", doing: "", doneAt: now },
});

/** The address as it is kept, the first of the picked rows in it whole and how many there are. */
const placeOf = (place: string, picked: readonly string[], of: number) => (picked.length || of ? `${place}${place.includes("?") ? "&" : "?"}${new URLSearchParams([...picked.slice(0, PICKED_MOST).map((r) => ["picked", whole(r)]), ["of", String(Math.max(of, picked.length))]])}` : place);

/** Takes a question and answers it behind the page's back: the page asks how far it is (`askOf`). */
export async function ask(userId: number, q: { talk: number | null; question: string; more: boolean; place: string; /** Rows picked on the page. */ picked?: string[]; /** How many, when not all came. */ pickedOf?: number; /** Files kept for it (AiFile). */ files?: number[]; /** A question asked before: from the page and the rows it had. */ again?: number | null }, provider: Provider = relay(ASSISTANT_MODEL, ASSISTANT_EFFORT)): Promise<{ talk: number; ask: AskShown }> {
  const now = new Date(), question = whole(q.question);
  const { blocked } = await monthOf(now);
  if (blocked) throw new UserError(WHY_SAID[blocked]);
  const files = await filesOf(userId, q.files ?? []);
  await closeLost(userId, now);
  await prisma.assistantTalk.deleteMany({ where: { userId, pinned: false, lastAt: { lt: new Date(now.getTime() - TALK_DAYS * 86_400_000) }, ...(q.talk ? { id: { not: q.talk } } : {}) } });
  const before = q.again ? await prisma.assistantAsk.findFirst({ where: { id: q.again, talk: { userId } }, select: { place: true, files: true } }) : null;
  const row = await prisma.$transaction(async (tx) => {
    // one after the other: two presses at once are not two questions
    await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
    if (await tx.assistantAsk.count({ where: { state: "working", talk: { userId } } })) throw new UserError("It is still answering. Stop it, or wait for it to end.", "conflict");
    if (q.talk && !(await tx.assistantTalk.count({ where: { id: q.talk, userId } }))) throw new UserError(GONE, "stale");
    const talk = q.talk
      ? await tx.assistantTalk.update({ where: { id: q.talk }, data: { lastAt: now }, select: { id: true } })
      : await tx.assistantTalk.create({ data: { userId, title: cutTo(question.replace(/\s+/g, " "), TITLE_MOST) }, select: { id: true } });
    return tx.assistantAsk.create({ data: { talkId: talk.id, question, detailed: q.more, place: before?.place ?? placeOf(q.place, q.picked ?? [], q.pickedOf ?? 0), files: (before?.files ?? files) as unknown as Prisma.InputJsonValue } });
  });
  void answer(row.id, provider);
  return { talk: row.talkId, ask: shown(row) };
}

export async function askOf(userId: number, id: number): Promise<AskShown | null> {
  const a = await prisma.assistantAsk.findFirst({ where: { id, talk: { userId } } });
  if (!a) return null;
  if (a.state !== "working" || Date.now() - a.seenAt.getTime() <= LOST_MS) return (await withCards(userId, [shown(a)]))[0];
  await closeLost(userId, new Date());
  return shown(await prisma.assistantAsk.findUniqueOrThrow({ where: { id } }));
}

export async function stop(userId: number, id: number): Promise<void> {
  const { count } = await prisma.assistantAsk.updateMany({ where: { id, state: "working", talk: { userId } }, data: { state: "stopped", doing: "", doneAt: new Date() } });
  if (count) stopNow(id);
}

export async function talksOf(userId: number, find = ""): Promise<TalkShown[]> {
  const words = find.split(/\s+/).filter(Boolean).slice(0, 8);
  const rows = await prisma.assistantTalk.findMany({
    where: { userId, asks: { some: {} }, AND: words.map((w) => ({ OR: [{ title: { contains: w, mode: "insensitive" as const } }, { asks: { some: { question: { contains: w, mode: "insensitive" as const } } } }] })) },
    orderBy: [{ pinned: "desc" }, { lastAt: "desc" }], take: LISTED_MOST,
    select: { id: true, title: true, pinned: true, lastAt: true, asks: { where: { state: "working" }, select: { id: true }, take: 1 } },
  });
  return rows.map((t) => ({ id: t.id, title: t.title, pinned: t.pinned, at: t.lastAt.toISOString(), busy: t.asks.length > 0 }));
}

export async function talkOf(userId: number, id: number): Promise<{ id: number; title: string; asks: AskShown[] } | null> {
  await closeLost(userId, new Date());
  const t = await prisma.assistantTalk.findFirst({ where: { id, userId }, select: { id: true, title: true, asks: { orderBy: { id: "desc" }, take: TURNS_MOST } } });
  return t && { id: t.id, title: t.title, asks: await withCards(userId, t.asks.reverse().map(shown)) };
}

export async function changeTalk(userId: number, c: { id: number; title?: string; pinned?: boolean; remove?: true }): Promise<void> {
  const where = { id: c.id, userId };
  if (c.remove) {
    const open = await prisma.assistantAsk.findMany({ where: { state: "working", talk: where }, select: { id: true } });
    const { count } = await prisma.assistantTalk.deleteMany({ where });
    if (!count) throw new UserError(GONE, "stale");
    for (const a of open) stopNow(a.id);
    return;
  }
  // unpinned, its days begin anew: it does not go with the next question
  const data = c.title !== undefined ? { title: c.title, named: true } : { pinned: c.pinned, ...(c.pinned ? {} : { lastAt: new Date() }) };
  const { count } = await prisma.assistantTalk.updateMany({ where, data });
  if (!count) throw new UserError(GONE, "stale");
}

export interface AssistantState { blocked: string | null; near: boolean; spent: number; most: number; asks: number; trouble: string; /** Why it answers nothing now; null: it does. */ why: Why | null }
/** What the panel and Setup say of it. A key or credit that failed closes no box: the next question tries it again. */
export async function assistantState(): Promise<AssistantState> {
  const [m, setup] = await Promise.all([monthOf(), prisma.assistantSetup.findUniqueOrThrow({ where: { id: 1 }, select: { trouble: true } })]);
  const why = setup.trouble as Why;
  return { blocked: m.blocked && WHY_SAID[m.blocked], near: m.state === "near", spent: m.spent, most: m.most, asks: m.asks, trouble: BLOCKS.has(why) ? WHY_SAID[why] : "", why: m.blocked || (BLOCKS.has(why) ? why : null) };
}

export async function setLimit(most: number): Promise<void> {
  await prisma.assistantSetup.update({ where: { id: 1 }, data: { monthMost: most } });
}
