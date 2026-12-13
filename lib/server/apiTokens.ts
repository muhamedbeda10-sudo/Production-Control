import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { ApiToken, User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { actingAs } from "@/lib/server/auth";
import { audited } from "@/lib/server/audited";
import { UserError } from "@/lib/server/errors";
import {
  API_CALLS_PER_MINUTE, API_LAST_USED_EVERY_MS, API_TOKEN_PREFIX, CallWindow, apiTokenState, bearerToken, tokenHint, type ApiTokenDays,
} from "@/lib/domain/apiTokens";

// API tokens on the server (ADR 0075, #585): the owner makes and revokes them on Users; a request to /api/v1 that
// carries one runs as its account (actingAs), so every gate, every tool's access and the audit log see that account.
// Only the token's sha256 is kept: a copy of the database gives no usable token.

const DAY_MS = 24 * 60 * 60 * 1000;
const hashOf = (token: string): string => createHash("sha256").update(token).digest("hex");

/** A token as Users lists it: never its hash. */
export type ApiTokenRow = Omit<ApiToken, "hash">;

/** What the log keeps of a token (never its hash). */
const imageOf = (t: ApiTokenRow) => ({
  userId: t.userId, name: t.name, hint: t.hint, expiresAt: t.expiresAt.toISOString(), revokedAt: t.revokedAt?.toISOString() ?? null,
});

/** A new token for the account `userId`, made by the owner `by`: the token itself, shown once, and its row. */
export async function makeApiToken(by: Pick<User, "name" | "email">, o: { userId: number; name: string; days: ApiTokenDays }, now = new Date()): Promise<{ token: string; row: ApiTokenRow }> {
  const target = await prisma.user.findUnique({ where: { id: o.userId }, select: { email: true, active: true } });
  if (!target) throw new UserError("User not found.");
  if (!target.active) throw new UserError("That account is deactivated: reactivate it before giving it a token.", "forbidden");
  const token = `${API_TOKEN_PREFIX}${randomBytes(32).toString("hex")}`;
  const row = await prisma.$transaction(async (tx) => {
    const made = await tx.apiToken.create({
      data: { userId: o.userId, name: o.name, hash: hashOf(token), hint: tokenHint(token), createdBy: by.name || by.email, expiresAt: new Date(now.getTime() + o.days * DAY_MS) },
      omit: { hash: true },
    });
    await audited(tx, { entity: "ApiToken", id: made.id, action: "insert", subject: `${target.email} · ${made.name}`, after: imageOf(made) });
    return made;
  });
  return { token, row };
}

/** The token ends now; a revoked token stays listed (and in the log). */
export async function revokeApiToken(id: number, now = new Date()): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const was = await tx.apiToken.findUnique({ where: { id }, include: { user: { select: { email: true } } } });
    if (!was) throw new UserError("That token is not there any more.");
    if (was.revokedAt) return;
    const after = await tx.apiToken.update({ where: { id }, data: { revokedAt: now } });
    await audited(tx, { entity: "ApiToken", id, action: "update", subject: `${was.user.email} · ${was.name}`, before: imageOf(was), after: imageOf(after) });
  });
}

/** Every account's tokens, newest first, for Users. */
export async function apiTokenRows(): Promise<ApiTokenRow[]> {
  return prisma.apiToken.findMany({ orderBy: { id: "desc" }, omit: { hash: true } });
}

// ---- a request to /api/v1 ----

const calls = new CallWindow();

const noStore = { "Cache-Control": "no-store" };
/** An /api/v1 refusal: `{ error, code }` with its status. */
export const apiRefusal = (status: number, code: string, error: string): Response => Response.json({ error, code }, { status, headers: noStore });
/** An /api/v1 answer. */
export const apiAnswer = (data: unknown, status = 200): Response => Response.json(data, { status, headers: noStore });

/** Run an /api/v1 request as the account its token belongs to: no token, an unknown, revoked or ended one, or one
 *  over its calls a minute is refused before anything runs; a deactivated account runs nothing. */
export async function apiCall(request: Request, fn: (user: User) => Promise<Response>): Promise<Response> {
  const token = bearerToken(request.headers.get("authorization"));
  if (!token) return apiRefusal(401, "auth", "Send the account's API token: Authorization: Bearer atc_…");
  const now = new Date();
  const row = await prisma.apiToken.findUnique({ where: { hash: hashOf(token) } });
  if (!row || apiTokenState(row, now) !== "active") return apiRefusal(401, "auth", "That API token is not valid: unknown, revoked or past its end. Ask the owner for a new one (Users).");
  if (!calls.take(row.id, now.getTime())) return apiRefusal(429, "busy", `At most ${API_CALLS_PER_MINUTE} calls a minute for one token: wait a moment.`);
  if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() >= API_LAST_USED_EVERY_MS) {
    await prisma.apiToken.update({ where: { id: row.id }, data: { lastUsedAt: now } }).catch(() => {});
  }
  try {
    const out = await actingAs(row.userId, fn);
    return out ?? apiRefusal(401, "auth", "The token's account is deactivated.");
  } catch (e) {
    console.error("API: the call failed", e);
    return apiRefusal(500, "error", "The call failed on the server. Nothing was changed unless the answer said so; try again.");
  }
}

/** The JSON body of an /api/v1 request (an object), or why it is not one. Empty = {}. */
export async function apiBody(request: Request, maxBytes: number): Promise<Record<string, unknown> | Response> {
  if (Number(request.headers.get("content-length") ?? 0) > maxBytes) return apiRefusal(413, "invalid", "The request is too large.");
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > maxBytes) return apiRefusal(413, "invalid", "The request is too large.");
  const raw = new TextDecoder().decode(bytes);
  if (!raw.trim()) return {};
  try {
    const v: unknown = JSON.parse(raw);
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    // answered below
  }
  return apiRefusal(400, "invalid", "The body must be a JSON object.");
}
