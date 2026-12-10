// The number lock (H5 S0), from the command line: take or check the fingerprint of every engine figure for an inputs set.
//   npx tsx scripts/tracking-number-lock.ts <inputs.json[.gz]> --write <lock.json>   take it
//   npx tsx scripts/tracking-number-lock.ts <inputs.json[.gz]> --check <lock.json>   compare (exit 1 on any difference)
//   npx tsx scripts/tracking-number-lock.ts <inputs.json[.gz]> --reference           compare with the frozen B17 engine
//   add --screens to --write / --check: the screen lock (H5 S3, lib/tracking/screenLock.ts), the rows every screen gets
//   add --excel to --write / --check: the Excel lock (H5 S4, lib/tracking/excelLock.ts), every part of the report file
// <inputs> is the engine's inputs (TrackInputs) or a TrackRow export `{ meta, rows }` (lib/tracking/inputs.ts).
// The app image carries a bundled build (scripts/dist/tracking-number-lock.mjs, made in the Dockerfile), so on the server:
//   docker cp <export> <atc-app>:/tmp/in.json.gz && docker exec <atc-app> node scripts/dist/tracking-number-lock.mjs /tmp/in.json.gz --reference
// Run it on the live inputs after every deploy that touches the engine: zero differences for a refactor (DEPLOY.md).
// esbuild comes with tsx (a dev dependency), present in the image's build stage.
import { readFileSync, writeFileSync } from "node:fs";
import { DROPPED_KEYS, diffLocks, readInputsFile, takeLock, type NumberLock } from "../lib/tracking/numberLock";
import { diffScreenLocks, takeScreenLock, type ScreenLock } from "../lib/tracking/screenLock";
import { diffExcelLocks, takeExcelLock, type ExcelLock } from "../lib/tracking/excelLock";
import { ENG as REFERENCE } from "../tests/fixtures/tracking/engine-reference-b17.js";

const args = process.argv.slice(2), screens = args.includes("--screens"), excel = args.includes("--excel");
const [file, mode, lockFile] = args.filter((a) => a !== "--screens" && a !== "--excel");
const usage = () => {
  console.error("usage: tsx scripts/tracking-number-lock.ts <inputs.json[.gz]> --write|--check <lock.json> [--screens|--excel] | --reference");
  process.exit(2);
};
if (!file || !(mode === "--reference" || ((mode === "--write" || mode === "--check") && lockFile)) || ((screens || excel) && mode === "--reference")) usage();
const inp = readInputsFile(file);

/** One lock: how to take it (and how many things it fingerprinted), how two of them differ, its name in the output. */
interface Lock<T> { label: string; take: () => Promise<T> | T; size: (l: T) => string; diff: (before: T, after: T) => string[] }
const LOCKS = {
  number: { label: "number lock", take: () => takeLock(inp), size: (l) => `${l.days.length} recorded days, ${Object.keys(l.runs).length} engine runs`, diff: diffLocks } satisfies Lock<NumberLock>,
  screens: { label: "screen lock", take: () => takeScreenLock(inp), size: (l) => `${l.days.length} recorded days, ${Object.keys(l.screens).length} screens`, diff: diffScreenLocks } satisfies Lock<ScreenLock>,
  excel: { label: "excel lock", take: () => takeExcelLock(inp, readFileSync("data/tracking/report-template.xlsx")), size: (l) => `${l.days.length} report files, ${Object.keys(l.parts).length} parts`, diff: diffExcelLocks } satisfies Lock<ExcelLock>,
};

async function run<T>(lock: Lock<T>): Promise<number> {
  const t0 = Date.now(), now = await lock.take();
  console.log(`${lock.size(now)} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  if (mode === "--write") {
    writeFileSync(lockFile, JSON.stringify(now, null, 1) + "\n");
    console.log(`${lock.label} written: ${lockFile}`);
    return 0;
  }
  const reference = mode === "--reference";
  const before = reference ? (takeLock(inp, REFERENCE) as T) : (JSON.parse(readFileSync(lockFile, "utf8")) as T);
  if (lock === (LOCKS.number as unknown) && DROPPED_KEYS.length) console.log(`result keys dropped on purpose (not compared): ${DROPPED_KEYS.join(", ")}`);
  const diff = lock.diff(before, now);
  if (diff.length) {
    console.error(`${lock.label}: ${diff.length} differences:\n${diff.slice(0, 50).join("\n")}`);
    return 1;
  }
  console.log(`${lock.label}: identical${reference ? " to the frozen engine" : ""}`);
  return 0;
}

void run<unknown>((screens ? LOCKS.screens : excel ? LOCKS.excel : LOCKS.number) as Lock<unknown>).then((code) => process.exit(code));
