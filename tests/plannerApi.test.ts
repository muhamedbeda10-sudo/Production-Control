import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The app's calls to the planner (lib/server/plannerApi.ts, audit DEBT-22 / DEBT-23): a timeout, a stop and an
// unreachable planner are told apart; an accept carries an Idempotency-Key and a timed-out one is asked once more with
// the same key; an answer that is not JSON is refused; the API contract is checked against the planner's own number.

vi.mock("server-only", () => ({}));

import { planner, plannerFailure, plannerPost } from "@/lib/server/plannerApi";
import { PLANNER_API, plannerContract } from "@/lib/domain/plannerContract";
import { UserError } from "@/lib/server/errors";

type Seen = { url: string; method: string; headers: Headers };
let seen: Seen[] = [];

/** A planner that answers `reply(n)` for the n-th call (pings aside), or never answers when it returns "hang". */
function stub(reply: (n: number, s: Seen) => Response | "hang" | "down") {
  let n = 0;
  vi.stubGlobal("fetch", vi.fn((url: string, init: RequestInit) => {
    const s = { url: String(url), method: init.method ?? "GET", headers: new Headers(init.headers) };
    if (s.url.endsWith("/api/ping")) return Promise.resolve(Response.json({ app: "atc-planning", api: PLANNER_API }));
    seen.push(s);
    const r = reply(n++, s);
    if (r === "down") return Promise.reject(new TypeError("fetch failed"));
    if (r !== "hang") return Promise.resolve(r);
    return new Promise((_, reject) => init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
  }));
}

beforeEach(() => {
  seen = [];
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("planner calls (DEBT-22)", () => {
  it("an unreachable planner says so", async () => {
    stub(() => "down");
    await expect(planner("/api/plans")).rejects.toThrow(/not reachable/);
  });

  it("a timeout is not 'not reachable': the planner is still working", async () => {
    stub(() => "hang");
    const p = planner("/api/plans", { timeoutMs: 1000 });
    const got = expect(p).rejects.toThrow(/still working/);
    await vi.advanceTimersByTimeAsync(1000);
    await got;
  });

  it("a change that times out says to check the plan list before trying again", () => {
    expect(plannerFailure("timeout", true)).toMatch(/check the plan list in Planning before trying again/);
    expect(plannerFailure("stopped", true)).toMatch(/^Stopped before Planning answered\. It may still finish/);
    expect(plannerFailure("timeout", false)).not.toMatch(/plan list/);
  });

  it("the caller's stop is a stop", async () => {
    stub(() => "hang");
    const stop = new AbortController();
    const p = plannerPost("/api/sim/start", {}, { signal: stop.signal });
    const got = expect(p).rejects.toThrow(/^Stopped before Planning answered/);
    stop.abort();
    await got;
    expect(seen[0].headers.has("Idempotency-Key")).toBe(false); // only the accept is keyed
  });

  it("an accept carries a key; a timed-out one is asked once more with the same key and gets the first answer", async () => {
    stub((n) => (n === 0 ? "hang" : Response.json({ recorded: 3, carried: 1, already: true })));
    const p = plannerPost<{ recorded: number }>("/api/plan/accept", { path: "x" }, { timeoutMs: 1000 });
    await vi.advanceTimersByTimeAsync(1000);
    await expect(p).resolves.toMatchObject({ recorded: 3 });
    expect(seen).toHaveLength(2);
    const k = seen[0].headers.get("Idempotency-Key");
    expect(k).toMatch(/^[0-9a-f-]{36}$/);
    expect(seen[1].headers.get("Idempotency-Key")).toBe(k);
  });

  it("an accept that times out twice is not asked a third time", async () => {
    stub(() => "hang");
    const p = plannerPost("/api/plan/accept", { path: "x" }, { timeoutMs: 1000 });
    const got = expect(p).rejects.toThrow(/still working on it.*check the plan list/);
    await vi.advanceTimersByTimeAsync(2000);
    await got;
    expect(seen).toHaveLength(2);
  });

  it("refuses a 2xx answer that is not JSON; an empty one is null", async () => {
    stub((n) => new Response(n === 0 ? "<html>proxy page</html>" : "", { status: 200 }));
    await expect(planner("/api/plans")).rejects.toBeInstanceOf(UserError);
    await expect(planner("/api/plans")).resolves.toBeNull();
  });

  it("keeps the caller's headers given as a Headers object, and the planner's own", async () => {
    stub(() => Response.json({}));
    await planner("/api/plans", { headers: new Headers({ "X-Extra": "1" }) });
    expect(seen[0].headers.get("X-Extra")).toBe("1");
    expect(seen[0].headers.get("X-Forwarded-Prefix")).toBe("/planning");
  });

  it("passes the planner's own error on", async () => {
    stub(() => Response.json({ error: "Plan R1 is already accepted" }, { status: 409 }));
    await expect(plannerPost("/api/plan/accept", { path: "x" })).rejects.toThrow("Planning answered: Plan R1 is already accepted");
  });
});

describe("the planner's API contract (DEBT-23)", () => {
  it("is the same number in this app and in the planner", () => {
    const py = readFileSync("planner/97_App/app.py", "utf8");
    expect(Number(/^API_VERSION = (\d+)$/m.exec(py)?.[1])).toBe(PLANNER_API);
  });

  it("ok when the numbers match, a warning naming the fix when not", () => {
    expect(plannerContract({ app: "atc-planning", api: PLANNER_API, build: "0123456789abcdef" })).toEqual({ state: "ok", api: PLANNER_API, build: "0123456789ab" });
    const old = plannerContract({ app: "atc-planning", version: "2.0" });
    expect(old).toMatchObject({ state: "mismatch", api: null });
    expect(old.state !== "ok" && old.message).toMatch(/older planner.*redeploy atc-planner/);
    const ahead = plannerContract({ app: "atc-planning", api: PLANNER_API + 1 });
    expect(ahead.state !== "ok" && ahead.message).toMatch(/deploy this app/);
    expect(plannerContract(null).state).toBe("unreachable");
  });
});
