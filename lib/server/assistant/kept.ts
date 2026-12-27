import "server-only";
import { prisma } from "@/lib/db";
import { KEPT_MOST, KEPT_WORD, sameName, type Kept, type KeptIn, type KeptKind } from "@/lib/domain/assistant/kept";
import { factoryDayISO } from "@/lib/domain/dates";
import { UserError, isUniqueViolation } from "@/lib/server/errors";

// What the assistant keeps of an account (#1384): the one read and the writes, for the chat, Setup and the API. Every
// change is in Change history (a trigger).

const GONE = "This is not kept any more.";

export async function keptOfUser(userId: number): Promise<Kept[]> {
  const rows = await prisma.assistantKept.findMany({ where: { userId }, orderBy: [{ kind: "asc" }, { id: "asc" }] });
  return rows.map((r) => ({ id: r.id, kind: r.kind as KeptKind, name: r.name, words: r.words, on: factoryDayISO(r.updatedAt) }));
}

/** The one of that name, however its letters are written. */
export const keptNamed = (all: readonly Kept[], kind: KeptKind, name: string): Kept | undefined => all.find((k) => k.kind === kind && sameName(k.name, name));

/** Keeps a thing, or puts new words in the place of the old ones: of the same name, or the one of `id`. */
export async function keep(userId: number, k: KeptIn, id: number | null = null): Promise<Kept[]> {
  const all = await keptOfUser(userId), was = id === null ? keptNamed(all, k.kind, k.name) : all.find((x) => x.id === id);
  if (id !== null && !was) throw new UserError(GONE, "stale");
  if (!was && all.length >= KEPT_MOST) throw new UserError(`${KEPT_MOST} things are kept already: remove one first.`);
  try {
    if (was) {
      const { count } = await prisma.assistantKept.updateMany({ where: { id: was.id, userId }, data: k });
      if (!count) throw new UserError(GONE, "stale");
    } else await prisma.assistantKept.create({ data: { userId, ...k } });
  } catch (e) {
    if (isUniqueViolation(e)) throw new UserError(`"${k.name}" is kept already under ${KEPT_WORD[k.kind]}.`, "conflict");
    throw e;
  }
  return keptOfUser(userId);
}

export async function forget(userId: number, id: number): Promise<Kept[]> {
  const { count } = await prisma.assistantKept.deleteMany({ where: { id, userId } });
  if (!count) throw new UserError(GONE, "stale");
  return keptOfUser(userId);
}
