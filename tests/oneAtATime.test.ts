import { describe, expect, it } from "vitest";
import { oneAtATime } from "@/lib/server/oneAtATime";

// The report file's builds (SCR-7): one at a time, a key asked again shares its build, a failed build is asked again.
const later = () => { let done!: (v: string) => void, fail!: (e: Error) => void; const p = new Promise<string>((r, j) => { done = r; fail = j; }); return { p, done, fail }; };
const tick = () => new Promise((r) => setImmediate(r));

describe("oneAtATime", () => {
  it("runs one job at a time, in the order asked", async () => {
    const q = oneAtATime<string>(5), started: string[] = [], a = later(), b = later();
    const ja = q.get("a", () => { started.push("a"); return a.p; });
    const jb = q.get("b", () => { started.push("b"); return b.p; });
    await tick();
    expect(started).toEqual(["a"]); // b waits for a
    a.done("A");
    expect(await ja).toBe("A");
    await tick();
    expect(started).toEqual(["a", "b"]);
    b.done("B");
    expect(await jb).toBe("B");
  });

  it("shares a job asked again by its key, under way or done", async () => {
    const q = oneAtATime<string>(5);
    let made = 0;
    const make = async () => { made++; return "x"; };
    const [x, y] = [q.get("k", make), q.get("k", make)];
    expect(x).toBe(y);
    await x;
    await q.get("k", make);
    expect(made).toBe(1);
  });

  it("drops a failed job (asked again, made again), and the next job still runs", async () => {
    const q = oneAtATime<string>(5), f = later();
    const bad = q.get("k", () => f.p), next = q.get("n", async () => "N");
    f.fail(new Error("boom"));
    await expect(bad).rejects.toThrow("boom");
    expect(await next).toBe("N");
    expect(await q.get("k", async () => "again")).toBe("again");
  });

  it("keeps the last few, and forgets the ones picked", async () => {
    const q = oneAtATime<string>(2);
    let made = 0;
    const make = (v: string) => async () => { made++; return v; };
    await q.get("1|a", make("a")); await q.get("1|b", make("b")); await q.get("1|c", make("c"));
    await q.get("1|a", make("a")); // the oldest went: made again
    expect(made).toBe(4);
    q.forget((k) => k.startsWith("1|"));
    await q.get("1|c", make("c"));
    expect(made).toBe(5);
  });
});
