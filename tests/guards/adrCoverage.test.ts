import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT, filesIn, ratchet } from "./ratchet";

// Testing (docs/testing.md, #281): every ADR that states a rule is named by a test ("ADR NNNN: ..."), so a rule that
// changes breaks a test that says which decision it was. An ADR with no rule to test (a process or hosting decision)
// says so in a line of its own: `_No rule test: <why>_`. Today's ADRs without either are the baseline, which may only
// shrink; ADR numbers are unique.

const ADR_DIR = path.join(ROOT, "docs/adr");
const ADRS = readdirSync(ADR_DIR).filter((f) => /^\d{4}-.*\.md$/.test(f)).sort();
const TEST_FILES = [
  ...filesIn(["lib", "tests", "app", "components"], /\.test\.tsx?$/),
  ...filesIn(["planner"], /^test_.*\.py$|_test\.py$/),
];

/** ADR numbers named by test text: "ADR 0015", "ADR 0019 + 0025", "ADRs 0012, 0013". */
function adrsNamed(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(/\bADRs?\s*(\d{4}(?:\s*(?:\+|,|and|&)\s*\d{4})*)/g)) for (const n of m[1].match(/\d{4}/g)!) out.add(n);
  return out;
}

describe("ADR coverage (docs/testing.md)", () => {
  const named = new Set(TEST_FILES.flatMap((f) => [...adrsNamed(readFileSync(path.join(ROOT, f), "utf8"))]));

  it("every ADR is named by a test, or says `_No rule test: <why>_`", () => {
    const missing = ADRS.filter((f) => !named.has(f.slice(0, 4)) && !/^_No rule test: .+_$/m.test(readFileSync(path.join(ADR_DIR, f), "utf8")));
    ratchet("adrCoverage", "adr-without-test", Object.fromEntries(missing.map((f) => [f, 1])), "Name the ADR in its rule test (\"ADR NNNN: ...\") or add `_No rule test: <why>_` to it.");
  });

  it("ADR numbers are unique", () => {
    const byNo = Object.groupBy(ADRS, (f) => f.slice(0, 4));
    ratchet("adrCoverage", "adr-number-twice", Object.fromEntries(Object.entries(byNo).filter(([, fs]) => fs!.length > 1).map(([n, fs]) => [n, fs!.length - 1])),
      "Give the new ADR the next free number (docs/adr/README.md).");
  });

  it("reads ADR numbers from test names (sanity)", () => {
    expect([...adrsNamed('it("ADR 0019 + 0025 (D131): ...") // ADR 0020 and ADRs 0012, 0013')]).toEqual(["0019", "0025", "0020", "0012", "0013"]);
    expect(TEST_FILES).toContain("lib/tracking/engine/rules.test.ts");
  });
});
