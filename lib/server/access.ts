import "server-only";
import type { User } from "@prisma/client";
import { getCurrentUser, hasPerm, hiddenTabsOf } from "@/lib/server/auth";
import { ACTIONS, can, type Action, type Who } from "@/lib/domain/access";
import type { ProductLine } from "@/lib/domain/lines";
import { NOT_SIGNED_IN } from "@/lib/domain/result";

// The access matrix on the server (lib/domain/access.ts, #272): `who` for an account, and `requireCan` — the one gate a
// server action or a route starts with. Not signed in is 401, not allowed 403, each with a fixed sentence and a code
// (docs/permissions.md, docs/errors.md).

/** What the matrix needs to know about an account. */
export function whoOf(user: User): Who {
  return { hidden: hiddenTabsOf(user), holds: (key) => hasPerm(user, key), owner: user.isOwner, admin: user.isAdmin };
}

/** Who a write names (Change history, `recordedBy`): the account and its name, else its email. */
export const actorOf = (user: Pick<User, "id" | "name" | "email">): { id: number; name: string | null } => ({ id: user.id, name: user.name ?? user.email ?? null });

/** Whether this account may do `action` (on `line`, or on any of its lines). */
export const userCan = (user: User, action: Action, line: ProductLine | null = null): boolean => can(whoOf(user), action, line);

export const ACCESS_TEXT = { auth: NOT_SIGNED_IN } as const;
/** The refusal of an action, naming it so the owner knows what to open. */
export const forbiddenText = (action: Action): string => `Not among your rights: ${ACTIONS[action].label.replace(/^./, (c) => c.toLowerCase())}. Ask the owner.`;

export type Denied = { ok: false; status: 401 | 403; code: "auth" | "forbidden"; error: string };
type Allowed = { ok: true; user: User };

/** The signed-in account when it may do `action` (on `line`), else why not. */
export async function requireCan(action: Action, line: ProductLine | null = null): Promise<Allowed | Denied> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, status: 401, code: "auth", error: ACCESS_TEXT.auth };
  if (!userCan(user, action, line)) return { ok: false, status: 403, code: "forbidden", error: forbiddenText(action) };
  return { ok: true, user };
}

/** A route's answer to a refusal: `{ error, code }` with its status. */
export const deniedResponse = (d: Denied): Response => Response.json({ error: d.error, code: d.code }, { status: d.status, headers: { "Cache-Control": "no-store" } });
