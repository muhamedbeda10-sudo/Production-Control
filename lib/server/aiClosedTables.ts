import "server-only";
import type { User } from "@prisma/client";
import { blockedTablesFor, blockedTablesForPerms } from "@/lib/domain/ai";
import { hasPerm } from "@/lib/server/auth";

/** The tables the assistant may not read for this person: those of the
 *  screens hidden from them, and those behind a right they do not hold
 *  (AI_PERM_TABLES). */
export function aiClosedTables(user: User | null, hidden: ReadonlySet<string>): string[] {
  return [...blockedTablesFor(hidden), ...blockedTablesForPerms((k) => !!user && hasPerm(user, k))];
}

/** Why a query was refused for naming a closed table. */
export const closedTableText = (table: string) =>
  `"${table}" belongs to a screen not opened for this person, or to a right they do not hold, so it cannot be read for them.`;
