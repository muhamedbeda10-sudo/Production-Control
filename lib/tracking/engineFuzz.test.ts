import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ENG } from "./engine";
import { differs, shake } from "./engineFuzz";
import { canonical, readInputsFile } from "./numberLock";
import { ENG as REFERENCE } from "../../tests/fixtures/tracking/engine-reference-b17.js";

// H5: the app's engine gives exactly what the frozen B17 engine gives, also on inputs shaken to reach rare branches
// (MO / BoM pins, Parts #, typos, '-' cells, moved dates). More cases: npx tsx scripts/tracking-engine-fuzz.ts 40
describe("engine = frozen reference on shaken inputs", () => {
  const base = readInputsFile(fileURLToPath(new URL("../../tests/fixtures/tracking/inputs-2026-12-09.json.gz", import.meta.url)));
  it.each([101, 102, 103, 104])("seed %i", (seed) => {
    const { inp, runs } = shake(base, seed);
    for (const run of runs) expect(differs(REFERENCE, ENG, inp, run, (x, y) => canonical(x) === canonical(y))).toEqual([]);
  }, 120_000);
});
