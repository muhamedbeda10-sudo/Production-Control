import "server-only";
import { logError } from "@/lib/server/errorLog";
import { randomBytes } from "node:crypto";
import type { User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { actingAs } from "@/lib/server/auth";
import { audited } from "@/lib/server/audited";
import { UserError } from "@/lib/server/errors";
import { sha256Hex } from "@/lib/server/importFiles";
import { cappedBody } from "@/lib/server/cappedBody";
import {
  API_CALLS_PER_MINUTE, API_LAST_USED_EVERY_MS, API_MAX_BODY, API_TOKEN_PREFIX, CallWindow, apiTokenState, bearerToken, tokenHint, type ApiTokenDays,
} from "@/lib/domain/apiTokens";

// API tokens on the server (ADR 0076, #585): the owner makes and revokes them on Users; a request to /api/v1 that
// carries one runs as its account (actingAs), so every gate, every tool's access and the audit log see that account.
// Only the token's sha256 is kept: a copy of the database gives no usable token.

const DAY_MS = 24 * 60 * 60 * 1000;
const hashOf = (token: string): string => sha256Hex(Buffer.from(token));

/** What the log keeps of a token (never its hash). */
const imageOf = (t: { userId: number; name: string; hint: string; expiresAt: Date; revokedAt: Date | null }) => ({
  userId: t.userId, name: t.name, hint: t.hint, expiresAt: t.expiresAt.toISOString(), revokedAt: t.revokedAt?.toISOString() ?? null,
});

/** A new token for the account `userId`, made by the owner `by`: the token itself, shown once and never kept. */
export async function makeApiToken(by: Pick<User, "name" | "email">, o: { userId: number; name: string; days: ApiTokenDays }, now = new Date()): Promise<string> {
  const target = await prisma.user.findUnique({ where: { id: o.userId }, select: { email: true, active: true } });
  if (!target) throw new UserError("User not found.");
  if (!target.active) throw new UserError("That account is deactivated: reactivate it before giving it a token.", "forbidden");
  const token = `${API_TOKEN_PREFIX}${randomBytes(32).toString("hex")}`;
  await prisma.$transaction(async (tx) => {
    const made = await tx.apiToken.create({
      data: { userId: o.userId, name: o.name, hash: hashOf(token), hint: tokenHint(token), createdBy: by.name || by.email, expiresAt: new Date(now.getTime() + o.days * DAY_MS) },
      omit: { hash: true },
    });
    await audited(tx, { entity: "ApiToken", id: made.id, action: "insert", subject: `${target.email} · ${made.name}`, after: imageOf(made) });
  });
  return token;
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

// ---- a request to /api/v1 ----

const calls = new CallWindow();

const noStore = { "Cache-Control": "private, no-store" };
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
  // noted on the side, never waited for: a missed note costs only the Users page's "Last used"
  if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() >= API_LAST_USED_EVERY_MS) {
    void prisma.apiToken.update({ where: { id: row.id }, data: { lastUsedAt: now } }).catch(() => {});
  }
  try {
    const out = await actingAs(row.userId, fn);
    return out ?? apiRefusal(401, "auth", "The token's account is deactivated.");
  } catch (e) {
    logError("API: the call failed", e);
    return apiRefusal(500, "error", "The call failed on the server. Nothing was changed unless the answer said so; try again.");
  }
}

/** The body of an /api/v1 request, at most `max` bytes, or the refusal. */
export async function apiBytes(request: Request, max: number): Promise<Buffer | Response> {
  const bytes = await cappedBody(request, max);
  return bytes ? Buffer.from(bytes) : apiRefusal(413, "invalid", "The request is too large.");
}

/** The JSON body of an /api/v1 request (an object), or why it is not one. Empty = {}. */
export async function apiBody(request: Request): Promise<Record<string, unknown> | Response> {
  const bytes = await apiBytes(request, API_MAX_BODY);
  if (bytes instanceof Response) return bytes;
  const raw = bytes.toString("utf8");
  if (!raw.trim()) return {};
  try {
    const v: unknown = JSON.parse(raw);
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    // answered below
  }
  return apiRefusal(400, "invalid", "The body must be a JSON object.");
}
