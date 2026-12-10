// The number lock (H5 S0), from the command line: take or check the fingerprint of every engine figure for an inputs set.
//   npx tsx scripts/tracking-number-lock.ts <inputs.json[.gz]> --write <lock.json>   take it
//   npx tsx scripts/tracking-number-lock.ts <inputs.json[.gz]> --check <lock.json>   compare (exit 1 on any difference)
//   npx tsx scripts/tracking-number-lock.ts <inputs.json[.gz]> --reference           compare with the frozen B17 engine
// <inputs> is the engine's inputs (TrackInputs) or a TrackRow export `{ meta, rows }` (lib/tracking/inputs.ts).
// The app image carries a bundled build (scripts/dist/tracking-number-lock.mjs, made in the Dockerfile), so on the server:
//   docker cp <export> <atc-app>:/tmp/in.json.gz && docker exec <atc-app> node scripts/dist/tracking-number-lock.mjs /tmp/in.json.gz --reference
// Run it on the live inputs after every deploy that touches the engine: zero differences for a refactor.
import { readFileSync, writeFileSync } from "node:fs";
import { diffLocks, goneKeys, readInputsFile, takeLock, type NumberLock } from "../lib/tracking/numberLock";
import { ENG as REFERENCE } from "../tests/fixtures/tracking/engine-reference-b17.js";

const [file, mode, lockFile] = process.argv.slice(2);
const usage = () => {
  console.error("usage: tsx scripts/tracking-number-lock.ts <inputs.json[.gz]> --write|--check <lock.json> | --reference");
  process.exit(2);
};
if (!file || !(mode === "--reference" || ((mode === "--write" || mode === "--check") && lockFile))) usage();
const inp = readInputsFile(file);

const t = Date.now();
const lock = takeLock(inp);
const runs = Object.keys(lock.runs).length;
console.log(`${lock.days.length} recorded days, ${runs} engine runs in ${((Date.now() - t) / 1000).toFixed(1)} s (${Math.round((Date.now() - t) / runs)} ms a run)`);

if (mode === "--write") {
  writeFileSync(lockFile, JSON.stringify(lock, null, 1) + "\n");
  console.log(`lock written: ${lockFile}`);
} else {
  const before: NumberLock = mode === "--reference" ? takeLock(inp, REFERENCE) : JSON.parse(readFileSync(lockFile, "utf8"));
  const diff = diffLocks(before, lock);
  const { dropped, lost } = goneKeys(before, lock);
  if (dropped.length) console.log(`result keys dropped on purpose (not compared): ${dropped.join(", ")}`);
  if (lost.length) diff.push(`result keys no longer given and not in DROPPED_KEYS: ${lost.join(", ")}`);
  if (diff.length) {
    console.error(`${diff.length} differences:\n${diff.slice(0, 50).join("\n")}`);
    process.exit(1);
  }
  console.log(`number lock: identical${mode === "--reference" ? " to the frozen engine" : ""}`);
}
