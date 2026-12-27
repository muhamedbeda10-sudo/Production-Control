import "server-only";
import { prisma } from "@/lib/db";
import { USER_PREF_MAX } from "@/lib/domain/userPrefs";
import { listOf, macrosIn, withMacro, withoutMacro, type Checked, type Macro } from "@/lib/domain/macros";
import { UserError, isUniqueViolation } from "@/lib/server/errors";

// A person's macros (#1367), one text on their account. The ring, the API and the assistant read and change them through
// these, one macro at a time: two hands never write over each other's.

const PREF = "macros", TRIES = 5;
const keptOf = (userId: number) => prisma.userPref.findUnique({ where: { userId_key: { userId, key: PREF } }, select: { value: true } });

/** The macros of an account, in the order they were made. */
export const macrosOf = async (userId: number): Promise<Macro[]> => macrosIn(listOf((await keptOf(userId))?.value ?? ""));

/** Changes the kept list and writes it only over the very text it was read from. */
async function change(userId: number, next: (list: unknown[]) => Checked<unknown[]>): Promise<Macro[]> {
  for (let i = 0; i < TRIES; i++) {
    const kept = await keptOf(userId), c = next(listOf(kept?.value ?? ""));
    if (!c.ok) throw new UserError(c.error, "invalid");
    const value = JSON.stringify(c.value);
    if (value.length > USER_PREF_MAX) throw new UserError("There is no room for more macros: remove one first.", "invalid");
    if (kept) {
      const { count } = await prisma.userPref.updateMany({ where: { userId, key: PREF, value: kept.value }, data: { value } });
      if (count) return macrosIn(c.value);
    } else {
      try { await prisma.userPref.create({ data: { userId, key: PREF, value } }); return macrosIn(c.value); }
      catch (e) { if (!isUniqueViolation(e)) throw e; } // made by the other hand meanwhile
    }
  }
  throw new UserError("The macros were being changed elsewhere. Try again.", "stale");
}

/** Keeps a macro: a new one, or another name or other steps for one kept already. Keeping the older one again takes a
 *  change back, and brings a removed one back. */
export const keepMacro = (userId: number, m: Macro) => change(userId, (list) => withMacro(list, m));
export const removeMacro = (userId: number, id: string) => change(userId, (list) => ({ ok: true, value: withoutMacro(list, id) }));
