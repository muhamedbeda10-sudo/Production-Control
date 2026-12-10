// H5: the app's engine against the frozen reference on shaken inputs (lib/tracking/engineFuzz.ts).
//   npx tsx scripts/tracking-engine-fuzz.ts [cases=40] [first seed=1] [inputs=tests/fixtures/tracking/inputs-2026-12-09.json.gz]
import { ENG } from "../lib/tracking/engine";
import { differs, shake } from "../lib/tracking/engineFuzz";
import { canonical, readInputsFile } from "../lib/tracking/numberLock";
import { ENG as REFERENCE } from "../tests/fixtures/tracking/engine-reference-b17.js";

const [n = "40", s0 = "1", file = "tests/fixtures/tracking/inputs-2026-12-09.json.gz"] = process.argv.slice(2);
const base = readInputsFile(file), same = (x: unknown, y: unknown) => canonical(x) === canonical(y);
let bad = 0;
const t = Date.now();
for (let seed = +s0; seed < +s0 + +n; seed++) {
  const { inp, runs } = shake(base, seed);
  for (const run of runs) {
    const d = differs(REFERENCE, ENG, inp, run, same);
    if (d.length) { bad++; console.error(`seed ${seed} rd ${run.rd} ${run.shift}: ${d.join(", ")}`); }
  }
}
console.log(`${n} cases x 2 runs in ${((Date.now() - t) / 1000).toFixed(0)} s: ${bad ? bad + " runs differ" : "identical to the frozen engine"}`);
process.exit(bad ? 1 : 0);
