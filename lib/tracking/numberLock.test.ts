import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { TrackInputs } from "./engine";
import { canonical, diffLocks, takeLock, type NumberLock } from "./numberLock";

// The number lock (H5 S0): the engine's every figure, on every recorded day x shift of each inputs set, must stay
// exactly as locked. A refactor keeps it identical; a rule change updates the lock in its own PR, with its decision row
// (re-take: npx tsx scripts/tracking-number-lock.ts <inputs> --write <lock>).
// Result keys deliberately dropped from the engine (no app reader), listed so a missing key never passes unnoticed.
const DROPPED: string[] = [];

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url));
const inputs = (p: string): TrackInputs => JSON.parse(gunzipSync(read(p)).toString("utf8"));
const lock = (name: string): NumberLock => JSON.parse(read(`tests/fixtures/tracking/number-lock/${name}.json`).toString("utf8"));

// The seed file (what an empty database starts from) gives the very same figures as the repo fixture: one lock for both.
const SETS = [
  ["inputs-2026-12-09", "tests/fixtures/tracking/inputs-2026-12-09.json.gz"],
  ["inputs-2026-12-09", "data/tracking/sheet-final-2026-12-09.json.gz"],
] as const;

describe("number lock", () => {
  it.each(SETS)("%s (%s): every figure of every recorded day x shift is as locked", (name, file) => {
    const before = lock(name);
    const now = takeLock(inputs(file));
    expect(diffLocks(before, now)).toEqual([]);
    const kept = new Set(Object.values(now.runs).flatMap((r) => Object.keys(r)));
    const gone = [...new Set(Object.values(before.runs).flatMap((r) => Object.keys(r)))].filter((k) => !kept.has(k));
    expect(gone.filter((k) => !DROPPED.includes(k))).toEqual([]);
  }, 120_000);

  it("the live inputs, when an export is at hand (NUMBER_LOCK_LIVE=<inputs> NUMBER_LOCK_LIVE_LOCK=<lock>)", () => {
    const f = process.env.NUMBER_LOCK_LIVE, l = process.env.NUMBER_LOCK_LIVE_LOCK;
    if (!f || !l || !existsSync(f) || !existsSync(l)) return;
    const raw = readFileSync(f);
    const now = takeLock(JSON.parse((f.endsWith(".gz") ? gunzipSync(raw) : raw).toString("utf8")));
    expect(diffLocks(JSON.parse(readFileSync(l, "utf8")), now)).toEqual([]);
  }, 600_000);

  it("canonical text keeps apart what JSON blurs", () => {
    expect(canonical({ b: 1, a: [undefined, null, NaN, -0, 0, ""] })).toBe('{"a":[~u,null,~NaN,~-0,0,""],"b":1}');
    expect(canonical([1, , 2])).toBe("[1,~hole,2]");
    expect(canonical({ x: 1, y: 2 })).toBe(canonical({ y: 2, x: 1 }));
  });

  it("a changed figure shows as a difference on its run and key", () => {
    const a: NumberLock = { ver: "v", days: [1], runs: { "1|d": { dr: "x", dash: "y" } }, entry: { PLAN: "p" } };
    const b: NumberLock = { ...a, runs: { "1|d": { dr: "x", dash: "z" } } };
    expect(diffLocks(a, b)).toEqual(["1|d dash"]);
    expect(diffLocks(a, a)).toEqual([]);
  });
});
