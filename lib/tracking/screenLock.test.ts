import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import "@/tests/in2026";
import { readInputsFile } from "./numberLock";
import { diffScreenLocks, takeScreenLock, type ScreenLock } from "./screenLock";

// The screen lock (H5 S3): the rows every screen gets from the engine, on every recorded day of the repo fixture and of
// the seed file, must stay exactly as locked while the screens move from positions to names. A screen change on purpose
// re-takes it (npx tsx scripts/tracking-number-lock.ts <inputs> --write <lock> --screens) in its own PR.
const path = (p: string) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
const LOCK: ScreenLock = JSON.parse(readFileSync(path("tests/fixtures/tracking/screen-lock/inputs-2026-12-09.json"), "utf8"));

describe("screen lock", () => {
  it.each([
    ["the repo fixture", "tests/fixtures/tracking/inputs-2026-12-09.json.gz"],
    ["the seed file", "data/tracking/sheet-final-2026-12-09.json.gz"],
  ])("%s: every screen of every recorded day is as locked", (_, file) => {
    expect(diffScreenLocks(LOCK, takeScreenLock(readInputsFile(path(file))))).toEqual([]);
  }, 120_000);

  it("a changed screen shows by its day and name", () => {
    const a: ScreenLock = { days: [1], screens: { "1|tracker.tr": "x", "1|papers": "y" } };
    expect(diffScreenLocks(a, { days: [1], screens: { "1|tracker.tr": "x", "1|papers": "z" } })).toEqual(["1|papers"]);
    expect(diffScreenLocks(a, { days: [1], screens: { "1|tracker.tr": "x" } })).toEqual(["1|papers: missing"]);
  });
});
