import "server-only";
import { Prisma } from "@prisma/client";
import type { AssistantAnswer } from "@/lib/domain/assistant/answer";
import { prisma } from "@/lib/db";
import type { Learned } from "@/lib/domain/assistant/corrections";
import { crowdOf, isFull, KEPT_MOST, KEPT_WORD, noteOn, sameKept, sameName, type Kept, type KeptIn, type KeptKind, type NoteAsk, type Noted } from "@/lib/domain/assistant/kept";
import { factoryDayISO } from "@/lib/domain/dates";
import { UserError, isUniqueViolation } from "@/lib/server/errors";
import { logError } from "@/lib/server/errorLog";

// What the assistant keeps of an account (#1384): the one read and the writes, for the chat, Setup and the API. Every
// change is in Change history (a trigger).

const GONE = "This is not kept any more.";

export async function keptOfUser(userId: number, db: Prisma.TransactionClient = prisma): Promise<Kept[]> {
  const rows = await db.assistantKept.findMany({ where: { userId }, orderBy: [{ kind: "asc" }, { id: "asc" }] });
  return rows.map((r) => ({ id: r.id, kind: r.kind as KeptKind, name: r.name, words: r.words, on: factoryDayISO(r.updatedAt) }));
}

/** The one of that name, however its letters are written. */
export const keptNamed = (all: readonly Kept[], kind: KeptKind, name: string): Kept | undefined => all.find((k) => k.kind === kind && sameName(k.name, name));

/** Keeps a thing, or puts new words in the place of the old ones: of the same name, or the one of `id`. */
export async function keep(userId: number, k: KeptIn, id: number | null = null, db: Prisma.TransactionClient = prisma): Promise<Kept[]> {
  const all = await keptOfUser(userId, db), was = id === null ? keptNamed(all, k.kind, k.name) : all.find((x) => x.id === id);
  if (id !== null && !was) throw new UserError(GONE, "stale");
  if (!was && isFull(all, k.kind)) throw new UserError(`${KEPT_MOST} things are kept already: remove one first.`);
  if (!was && k.kind === "paper") await makeRoom(db, userId, k.kind);
  try {
    if (was) {
      const { count } = await db.assistantKept.updateMany({ where: { id: was.id, userId }, data: k });
      if (!count) throw new UserError(GONE, "stale");
    } else await db.assistantKept.create({ data: { userId, ...k } });
  } catch (e) {
    if (isUniqueViolation(e)) throw new UserError(`"${k.name}" is kept already under ${KEPT_WORD[k.kind]}.`, "conflict");
    throw e;
  }
  return keptOfUser(userId, db);
}

/** Of the kinds that make room by themselves the oldest goes when they are full. */
async function makeRoom(db: Prisma.TransactionClient, userId: number, kind: KeptKind): Promise<KeptIn | null> {
  const crowd = crowdOf(kind), seen = crowd ? await db.assistantKept.findMany({ where: { userId, kind: { in: [...crowd.kinds] } }, orderBy: [{ updatedAt: "asc" }, { id: "asc" }] }) : [];
  if (!crowd || seen.length < crowd.most) return null;
  const [gone] = seen;
  await forget(userId, gone.id, db);
  return { kind: gone.kind as KeptKind, name: gone.name, words: gone.words };
}

/** What the person put right on a paper that was recorded (#1427), kept for the next one. */
export const learn = (userId: number, learned: readonly Learned[]): Promise<void> => prisma.$transaction(async (tx) => {
  // two papers of one person at once, one after the other
  await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
  for (const { kept, back } of learned) {
    // the other way round was learned before, so it was no rule
    const wrong = (await keptOfUser(userId, tx)).find((k) => k.kind === "paper" && sameName(k.name, back.name) && sameName(k.words, back.words));
    if (wrong) await forget(userId, wrong.id, tx);
    else await keep(userId, kept, null, tx);
  }
});

export async function forget(userId: number, id: number, db: Prisma.TransactionClient = prisma): Promise<Kept[]> {
  const { count } = await db.assistantKept.deleteMany({ where: { id, userId } });
  if (!count) throw new UserError(GONE, "stale");
  return keptOfUser(userId, db);
}

const bare = ({ kind, name, words }: KeptIn): KeptIn => ({ kind, name, words });

/** What the assistant remembers or forgets with an answer that is shown, without a press; the line under the answer takes
 *  it back. Written with the answer itself (`tx`); one that cannot be done is left out: no answer is lost over it. */
export async function remembered(tx: Prisma.TransactionClient, userId: number, notes: readonly NoteAsk[]): Promise<Noted[]> {
  const out: Noted[] = [];
  for (const n of notes) {
    await tx.$executeRaw`SAVEPOINT remembered`;
    try {
      const one = await rememberedOne(tx, userId, n);
      if (one) out.push(one);
    } catch (e) {
      await tx.$executeRaw`ROLLBACK TO SAVEPOINT remembered`;
      if (!(e instanceof UserError)) logError("what the assistant remembers", new Error("it was not kept")); // its words are the person's
    }
  }
  return out;
}

async function rememberedOne(tx: Prisma.TransactionClient, userId: number, n: NoteAsk): Promise<Noted | null> {
  const all = await keptOfUser(userId, tx), was = noteOn(all, n);
  if (n.words === null) {
    if (!was) return null;
    await forget(userId, was.id, tx);
    return { did: "removed", id: was.id, now: null, was: bare(was) };
  }
  const now: KeptIn = { kind: n.kind, name: n.name, words: n.words };
  const out = was ? null : await makeRoom(tx, userId, n.kind);
  const { id } = keptNamed(await keep(userId, now, was?.id ?? null, tx), n.kind, n.name)!;
  return { did: was ? "changed" : "kept", id, now, was: was ? bare(was) : null, ...(out && { out }) };
}

const MOVED = "This was changed since. Open the list to put it right.";
/** Takes back one thing remembered under an answer (`at`: its place there), unless it was changed since. */
export async function takeBack(userId: number, ask: number, at: number): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "AssistantAsk" WHERE "id" = ${ask} FOR UPDATE`;
    const row = await tx.assistantAsk.findFirst({ where: { id: ask, state: "done", talk: { userId } }, select: { answer: true } });
    const answer = row?.answer as unknown as AssistantAnswer | undefined, n = answer?.noted?.[at];
    if (!answer || !n) throw new UserError(GONE, "stale");
    if (n.undone) return;
    const all = await keptOfUser(userId, tx), is = all.find((k) => k.id === n.id);
    if (n.now ? !is || !sameKept(is, n.now) : !!keptNamed(all, n.was!.kind, n.was!.name)) throw new UserError(MOVED, "stale");
    if (n.did === "kept") await forget(userId, n.id, tx);
    else await keep(userId, n.was!, n.did === "changed" ? n.id : null, tx);
    if (n.out && !keptNamed(all, n.out.kind, n.out.name)) await keep(userId, n.out, null, tx);
    const noted = answer.noted!.map((x, i): Noted => (i === at ? { ...x, undone: true } : x));
    await tx.assistantAsk.update({ where: { id: ask }, data: { answer: { ...answer, noted } as unknown as Prisma.InputJsonValue } });
  });
}

const LATELY_MOST = 12;
/** The last questions of the person's other talks: from them the assistant sees what they come back to. */
export async function askedLately(userId: number, talk: number): Promise<string[]> {
  const rows = await prisma.assistantAsk.findMany({ where: { talk: { userId }, talkId: { not: talk }, state: "done" }, orderBy: { id: "desc" }, take: LATELY_MOST, select: { question: true } });
  return [...new Set(rows.map((r) => r.question.replace(/\s+/g, " ").trim()))];
}
