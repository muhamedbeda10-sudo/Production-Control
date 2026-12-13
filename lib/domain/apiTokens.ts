// API tokens (ADR 0075, #585): a program outside the browser — a Claude session, a script — works the app as one
// account, with that account's rights, through /api/v1. The rules here are pure; the server's side (making, checking,
// revoking) is lib/server/apiTokens.ts.

/** Every token starts so: a person (or a scanner) sees what it is. 32 random bytes as hex follow. */
export const API_TOKEN_PREFIX = "atc_";
const TOKEN_RE = new RegExp(`^${API_TOKEN_PREFIX}[0-9a-f]{64}$`);

/** How long a new token is valid, in days: the owner picks one. */
export const API_TOKEN_DAYS = [30, 90, 365] as const;
export type ApiTokenDays = (typeof API_TOKEN_DAYS)[number];

/** Calls a token may make in a minute; the next waits (429). */
export const API_CALLS_PER_MINUTE = 120;
/** The largest request body read, in bytes. */
export const API_MAX_BODY = 1_000_000;
/** A token's last use is written at most this often (ms). */
export const API_LAST_USED_EVERY_MS = 60_000;

/** The token a request carries in `Authorization: Bearer atc_…`, or null when it carries none of that form. */
export function bearerToken(header: string | null | undefined): string | null {
  const m = /^Bearer\s+(\S+)\s*$/i.exec(header ?? "");
  return m && TOKEN_RE.test(m[1]) ? m[1] : null;
}

/** The last four characters, kept to tell tokens apart on Users (never enough to use one). */
export const tokenHint = (token: string): string => token.slice(-4);

export type ApiTokenState = "active" | "expired" | "revoked";

/** Whether a token still works now. */
export function apiTokenState(t: { expiresAt: Date; revokedAt: Date | null }, now: Date): ApiTokenState {
  if (t.revokedAt) return "revoked";
  return t.expiresAt.getTime() <= now.getTime() ? "expired" : "active";
}

/** A minute's window of calls per token: `take` answers whether one more call fits, counting it when it does. The
 *  window is held in the app's memory (one app container, ADR 0075); a restart starts every count again. */
export class CallWindow {
  private readonly calls = new Map<number, number[]>();
  constructor(private readonly perMinute = API_CALLS_PER_MINUTE) {}

  take(tokenId: number, nowMs: number): boolean {
    const since = nowMs - 60_000;
    const kept = (this.calls.get(tokenId) ?? []).filter((t) => t > since);
    const ok = kept.length < this.perMinute;
    if (ok) kept.push(nowMs);
    // a token that went quiet leaves nothing behind
    if (kept.length) this.calls.set(tokenId, kept);
    else this.calls.delete(tokenId);
    return ok;
  }
}
