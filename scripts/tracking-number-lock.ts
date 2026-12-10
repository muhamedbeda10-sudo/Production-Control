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

if (excel) {
  const t0 = Date.now();
  void takeExcelLock(inp, readFileSync("data/tracking/report-template.xlsx")).then((now) => {
    console.log(`${now.days.length} report files, ${Object.keys(now.parts).length} parts in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    if (mode === "--write") {
      writeFileSync(lockFile, JSON.stringify(now, null, 1) + "\n");
      console.log(`excel lock written: ${lockFile}`);
    } else {
      const diff = diffExcelLocks(JSON.parse(readFileSync(lockFile, "utf8")) as ExcelLock, now);
      if (diff.length) {
        console.error(`${diff.length} parts differ:\n${diff.slice(0, 50).join("\n")}`);
        process.exit(1);
      }
      console.log("excel lock: identical");
    }
    process.exit(0);
  });
} else if (screens) {
  const t0 = Date.now(), now = takeScreenLock(inp);
  console.log(`${now.days.length} recorded days, ${Object.keys(now.screens).length} screens in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  if (mode === "--write") {
    writeFileSync(lockFile, JSON.stringify(now, null, 1) + "\n");
    console.log(`screen lock written: ${lockFile}`);
  } else {
    const diff = diffScreenLocks(JSON.parse(readFileSync(lockFile, "utf8")) as ScreenLock, now);
    if (diff.length) {
      console.error(`${diff.length} screens differ:\n${diff.slice(0, 50).join("\n")}`);
      process.exit(1);
    }
    console.log("screen lock: identical");
  }
  process.exit(0);
}

if (!excel) {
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
    if (DROPPED_KEYS.length) console.log(`result keys dropped on purpose (not compared): ${DROPPED_KEYS.join(", ")}`);
    if (diff.length) {
      console.error(`${diff.length} differences:\n${diff.slice(0, 50).join("\n")}`);
      process.exit(1);
    }
    console.log(`number lock: identical${mode === "--reference" ? " to the frozen engine" : ""}`);
  }
}
