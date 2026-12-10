import { describe, it, expect } from "vitest";
import {
  ConcurrencyGate,
  MAX_FAILURES_PER_ACCOUNT,
  MAX_FAILURES_PER_ADDRESS,
  MAX_FAILURES_PER_ADDRESS_ANY,
  clientAddress,
  loginThrottled,
  trustedProxyHops,
} from "./loginThrottle";

describe("loginThrottled", () => {
  it("lets a few mistakes through", () => {
    expect(loginThrottled({ account: 0, address: 0 })).toBe(false);
    expect(loginThrottled({ account: MAX_FAILURES_PER_ACCOUNT - 1, address: MAX_FAILURES_PER_ADDRESS - 1 })).toBe(false);
  });

  it("waits once one account has too many failures from one place", () => {
    expect(loginThrottled({ account: MAX_FAILURES_PER_ACCOUNT, address: MAX_FAILURES_PER_ACCOUNT })).toBe(true);
  });

  it("waits once one place has too many failures across accounts — for the accounts that failed from there", () => {
    expect(loginThrottled({ account: 1, address: MAX_FAILURES_PER_ADDRESS })).toBe(true);
  });

  it("lets a worker behind the factory's one address in while others there are locked out (SEC-3)", () => {
    expect(loginThrottled({ account: 0, address: MAX_FAILURES_PER_ADDRESS_ANY - 1 })).toBe(false);
  });

  it("stops one password sprayed over many emails from one place: every account waits past the hard cap (audit review 10-12)", () => {
    expect(loginThrottled({ account: 0, address: MAX_FAILURES_PER_ADDRESS_ANY })).toBe(true);
    expect(MAX_FAILURES_PER_ADDRESS_ANY).toBeGreaterThan(MAX_FAILURES_PER_ADDRESS);
  });

  it("never counts one account from everywhere — a stranger cannot keep a colleague locked out", () => {
    // one failure from each of many places: no single place reaches its cap
    expect(loginThrottled({ account: 1, address: 1 })).toBe(false);
  });
});

describe("clientAddress", () => {
  const from = (h: Record<string, string>) => (n: string) => h[n] ?? null;

  it("takes the hop the trusted proxy appended — the right-most — not the one the client typed (SEC-3)", () => {
    expect(clientAddress(from({ "x-forwarded-for": "6.6.6.6, 41.33.1.2" }), { trustedHops: 1 })).toBe("41.33.1.2");
    expect(clientAddress(from({ "x-forwarded-for": "41.33.1.2" }), { trustedHops: 1 })).toBe("41.33.1.2");
  });

  it("behind a chain of proxies, counts that many hops from the right", () => {
    expect(clientAddress(from({ "x-forwarded-for": "6.6.6.6, 41.33.1.2, 10.0.0.5" }), { trustedHops: 2 })).toBe("41.33.1.2");
    expect(clientAddress(from({ "x-forwarded-for": "41.33.1.2" }), { trustedHops: 3 })).toBe("41.33.1.2");
  });

  it("falls back to x-real-ip, then to one shared bucket", () => {
    expect(clientAddress(from({ "x-real-ip": "41.33.1.9" }), { trustedHops: 1 })).toBe("41.33.1.9");
    expect(clientAddress(from({}), { trustedHops: 1 })).toBe("unknown");
  });

  it("ignores the forwarding headers without a trusted proxy (the client can type them)", () => {
    expect(clientAddress(from({ "x-forwarded-for": "41.33.1.2" }), { trustedHops: 0 })).toBe("unknown");
    expect(clientAddress(from({ "x-real-ip": "41.33.1.9" }), { trustedHops: 0 })).toBe("unknown");
    expect(clientAddress(from({}), { trustedHops: 0 })).toBe("unknown");
  });
});

describe("trustedProxyHops", () => {
  it("reads TRUST_PROXY, Vercel trusts one hop, nothing set trusts none", () => {
    expect(trustedProxyHops({ TRUST_PROXY: "1" })).toBe(1);
    expect(trustedProxyHops({ TRUST_PROXY: "2" })).toBe(2);
    expect(trustedProxyHops({ VERCEL: "1" })).toBe(1);
    expect(trustedProxyHops({})).toBe(0);
    expect(trustedProxyHops({ TRUST_PROXY: "yes" })).toBe(0);
  });
});

describe("ConcurrencyGate", () => {
  it("runs at most `size` at once, queues `queue` more and turns the rest away", async () => {
    const gate = new ConcurrencyGate(2, 1);
    let running = 0, most = 0;
    const releases: (() => void)[] = [];
    const job = () => new Promise<string>((done) => {
      running++;
      most = Math.max(most, running);
      releases.push(() => { running--; done("ran"); });
    });
    const runs = [gate.run(job), gate.run(job), gate.run(job), gate.run(job)];
    expect(await runs[3]).toBeNull(); // past the queue: told to wait at once
    await Promise.resolve();
    expect(running).toBe(2);
    releases.shift()!();
    await new Promise((r) => setTimeout(r, 0));
    expect(running).toBe(2); // the queued one took the freed slot
    while (releases.length) releases.shift()!();
    await new Promise((r) => setTimeout(r, 0));
    releases.shift()?.();
    expect(await Promise.all(runs.slice(0, 3))).toEqual(["ran", "ran", "ran"]);
    expect(most).toBe(2);
  });
});
