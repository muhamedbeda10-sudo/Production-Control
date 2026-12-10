import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT, filesIn, ratchet, raw } from "./ratchet";

// Testing (docs/testing.md, #281): every ADR that states a rule is named by a test title ("ADR NNNN: ..." in an it /
// test / describe; a Python test may name it in its test file), so a rule that
// changes breaks a test that says which decision it was. An ADR with no rule to test (a process or hosting decision)
// says so in a line of its own: `_No rule test: <why>_`. Today's ADRs without either are the baseline, which may only
// shrink; ADR numbers are unique.

const ADRS = readdirSync(path.join(ROOT, "docs/adr")).filter((f) => /^\d{4}-.*\.md$/.test(f)).sort();
const TS_TESTS = filesIn(["lib", "tests", "app", "components"], /\.test\.tsx?$/).filter((f) => f !== "tests/guards/adrCoverage.test.ts");
const PY_TESTS = filesIn(["planner"], /^test_.*\.py$|_test\.py$/);
/** The titles of a TypeScript test file's it / test / describe calls. */
const titles = (text: string) => [...text.matchAll(/\b(?:it|test|describe)(?:\.\w+)*\(\s*(["'`])((?:(?!\1)[^\\]|\\.)*)\1/g)].map((m) => m[2]).join("\n");

/** ADR numbers named by test text: "ADR 0015", "ADR 0019 + 0025", "ADRs 0012, 0013". */
function adrsNamed(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(/\bADRs?\s*(\d{4}(?:\s*(?:\+|,|and|&)\s*\d{4})*)/g)) for (const n of m[1].match(/\d{4}/g)!) out.add(n);
  return out;
}

describe("ADR coverage (docs/testing.md)", () => {
  const named = new Set([...TS_TESTS.map((f) => titles(raw(f))), ...PY_TESTS.map(raw)].flatMap((t) => [...adrsNamed(t)]));

  it("every ADR is named by a test, or says `_No rule test: <why>_`", () => {
    const missing = ADRS.filter((f) => !named.has(f.slice(0, 4)) && !/^_No rule test: .+_$/m.test(raw(`docs/adr/${f}`)));
    ratchet("adrCoverage", "adr-without-test", Object.fromEntries(missing.map((f) => [f, 1])), "Name the ADR in its rule test (\"ADR NNNN: ...\") or add `_No rule test: <why>_` to it.");
  });

  it("ADR numbers are unique", () => {
    const byNo = Object.groupBy(ADRS, (f) => f.slice(0, 4));
    ratchet("adrCoverage", "adr-number-twice", Object.fromEntries(Object.entries(byNo).filter(([, fs]) => fs!.length > 1).map(([n, fs]) => [n, fs!.length - 1])),
      "Give the new ADR the next free number (docs/adr/README.md).");
  });

  // pytest collects only `def test_*` (or a `Test*` class): a check left in `main()` never runs in check:premerge (#350)
  it("every planner test file has a test pytest collects", () => {
    expect(PY_TESTS.filter((f) => !/^\s*(?:async\s+)?def test_\w*\(|^class Test\w*/m.test(raw(f)))).toEqual([]);
  });

  it("reads ADR numbers from test names (sanity)", () => {
    expect([...adrsNamed("ADR 9991 + 9992 (D131) and ADRs 9993, 9994")]).toEqual(["9991", "9992", "9993", "9994"]);
    expect(titles('it("ADR 9995: a rule", () => {}); // ADR 9996\ndescribe.skip(`ADR 9997 x`, f)')).toBe("ADR 9995: a rule\nADR 9997 x");
    expect(TS_TESTS).toContain("lib/tracking/engine/rules.test.ts");
  });
});
