// Slowing down password guessing on the login page. Failed sign-ins are
// counted over a short window: too many for one account from one place, and
// the login waits the window out before it checks that account's password
// from there again. Counting per account AND place (not per account alone)
// keeps someone elsewhere from locking a colleague out by typing wrong
// passwords against their email — no cap counts one account from everywhere,
// or anyone could keep any account locked.
// One place with too many failures across accounts (a guesser trying many
// emails) also waits — but only for the accounts that already failed from
// there: the whole factory signs in from one address, and a worker who has
// not typed a wrong password still gets in while someone else is locked out
// (audit SEC-3). The place is only what a trusted proxy reports; without one
// every request shares one place. Pure, so the rule is tested without a
// database.

/** How far back failures are counted. */
export const LOGIN_WINDOW_MS = 15 * 60_000;
/** Failures for one email from one address before the login waits. */
export const MAX_FAILURES_PER_ACCOUNT = 8;
/** Failures from one address, any email, before the accounts that failed from there wait — a shared
 *  factory connection has many people behind it, so this one is generous. */
export const MAX_FAILURES_PER_ADDRESS = 40;
/** Failures from one address past which every account waits, one that never failed too: a guesser spraying one
 *  password over many emails (each new to the count) is stopped there (audit review 10-12). Three times the cap
 *  above, so a shift signing in on a bad morning stays far below it. */
export const MAX_FAILURES_PER_ADDRESS_ANY = 3 * MAX_FAILURES_PER_ADDRESS;
/** How long a failure is kept at all. */
export const LOGIN_FAILURE_KEEP_MS = 24 * 60 * 60_000;

export const LOGIN_THROTTLED = "Too many wrong passwords — wait 15 minutes and try again, or ask the admin to reset yours.";
export const LOGIN_BUSY = "Too many sign-ins at once — wait a moment and try again.";

/** Whether the login waits, given the failures counted in the window (this attempt's own aside). */
export function loginThrottled(failures: { account: number; address: number }): boolean {
  if (failures.account >= MAX_FAILURES_PER_ACCOUNT) return true;
  if (failures.address >= MAX_FAILURES_PER_ADDRESS_ANY) return true;
  return failures.address >= MAX_FAILURES_PER_ADDRESS && failures.account > 0;
}

/** How many proxies in front of the app append to x-forwarded-for: TRUST_PROXY=1 (Traefik, on the server),
 *  a larger number for a chain (a CDN before Traefik), 0 without one. Vercel overwrites the header itself. */
export function trustedProxyHops(env: Readonly<Record<string, string | undefined>>): number {
  const n = Number(env.TRUST_PROXY);
  if (Number.isInteger(n) && n > 0) return Math.min(n, 10);
  return env.VERCEL ? 1 : 0;
}

/** The address a request came from. A trusted proxy appends the address it saw to x-forwarded-for, so the
 *  client's own is the hop that many from the RIGHT — everything to its left the client could have typed
 *  (audit SEC-3). With no x-forwarded-for, x-real-ip (the proxy sets it). Without a trusted proxy those
 *  headers are whatever the client typed, so they are ignored and every request shares one address's
 *  allowance ("unknown"). */
export function clientAddress(get: (name: string) => string | null, opts: { trustedHops: number }): string {
  if (opts.trustedHops < 1) return "unknown";
  const hops = (get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (hops.length) return hops[Math.max(0, hops.length - opts.trustedHops)].slice(0, 64);
  const real = get("x-real-ip")?.trim();
  return real ? real.slice(0, 64) : "unknown";
}

/** At most `size` jobs at once, `queue` more waiting; past that `run` answers null at once (the password
 *  hashing runs in Node's small thread pool, which the files and DNS share — a burst of sign-ins must not
 *  fill it). */
export class ConcurrencyGate {
  private active = 0;
  private waiting: (() => void)[] = [];
  constructor(private readonly size: number, private readonly queue: number) {}

  async run<T>(job: () => Promise<T>): Promise<T | null> {
    if (this.active >= this.size) {
      if (this.waiting.length >= this.queue) return null;
      await new Promise<void>((go) => this.waiting.push(go));
    } else {
      this.active++;
    }
    try {
      return await job();
    } finally {
      const next = this.waiting.shift();
      if (next) next(); // the slot passes straight on
      else this.active--;
    }
  }
}
