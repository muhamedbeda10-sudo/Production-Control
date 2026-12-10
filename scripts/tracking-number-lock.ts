// The number lock (H5 S0), from the command line: take or check the fingerprint of every engine figure for an inputs set.
//   npx tsx scripts/tracking-number-lock.ts <inputs.json[.gz]> --write <lock.json>   take it
//   npx tsx scripts/tracking-number-lock.ts <inputs.json[.gz]> --check <lock.json>   compare (exit 1 on any difference)
//   npx tsx scripts/tracking-number-lock.ts <inputs.json[.gz]> --reference           compare with the frozen B17 engine
// The app image carries a bundled build (scripts/dist/tracking-number-lock.mjs, made in the Dockerfile), so on the server:
//   docker cp <export> <atc-app>:/tmp/in.json.gz && docker exec <atc-app> node scripts/dist/tracking-number-lock.mjs /tmp/in.json.gz --reference
// <inputs> is the engine's inputs (TrackInputs) or a TrackRow export `{ meta, rows }` (lib/tracking/inputs.ts).
// Run it on the live inputs before and after every deploy that touches the engine: zero differences for a refactor.
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { TrackInputs } from "../lib/tracking/engine";
import { fromRows, type InputRow, type InputsMeta } from "../lib/tracking/inputs";
import { diffLocks, takeLock, type NumberLock } from "../lib/tracking/numberLock";
import { ENG as REFERENCE } from "../tests/fixtures/tracking/engine-reference-b17.js";

const [file, mode, lockFile] = process.argv.slice(2);
if (!file || !((mode === "--write" || mode === "--check") && lockFile) && mode !== "--reference") {
  console.error("usage: tsx scripts/tracking-number-lock.ts <inputs.json[.gz]> --write|--check <lock.json> | --reference");
  process.exit(2);
}
const buf = readFileSync(file);
const raw = JSON.parse((file.endsWith(".gz") ? gunzipSync(buf) : buf).toString("utf8")) as TrackInputs | { meta: InputsMeta; rows: InputRow[] };
const inp = "rows" in raw && "meta" in raw ? fromRows({ ...raw.meta, rd: raw.meta.rd ?? "" }, raw.rows) : raw; // as lib/server/tracking.ts loads them

const t = Date.now();
const lock = takeLock(inp);
const runs = Object.keys(lock.runs).length;
console.log(`${lock.days.length} recorded days, ${runs} engine runs in ${((Date.now() - t) / 1000).toFixed(1)} s (${Math.round((Date.now() - t) / runs)} ms a run)`);
if (mode === "--reference") {
  const diff = diffLocks(takeLock(inp, REFERENCE), lock);
  if (diff.length) {
    console.error(`${diff.length} differences from the frozen engine:\n${diff.slice(0, 50).join("\n")}`);
    process.exit(1);
  }
  console.log("number lock: identical to the frozen engine on every key both give");
} else if (mode === "--write") {
  writeFileSync(lockFile!, JSON.stringify(lock, null, 1) + "\n");
  console.log(`lock written: ${lockFile}`);
} else {
  const before = JSON.parse(readFileSync(lockFile!, "utf8")) as NumberLock;
  const diff = diffLocks(before, lock);
  const dropped = [...new Set(Object.values(before.runs).flatMap((r) => Object.keys(r)))].filter((k) => !Object.values(lock.runs).some((r) => k in r));
  if (dropped.length) console.log(`result keys no longer given (not compared): ${dropped.join(", ")}`);
  if (diff.length) {
    console.error(`${diff.length} differences:\n${diff.slice(0, 50).join("\n")}`);
    process.exit(1);
  }
  console.log("number lock: identical");
}
