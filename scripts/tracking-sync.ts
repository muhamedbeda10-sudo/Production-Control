// Takes the tracking engine's inputs into the app's database (app cutover from the planning sheet, S1):
//   npx tsx scripts/tracking-sync.ts --sheet            read the planning sheet now (needs GOOGLE_SA_KEY)
//   npx tsx scripts/tracking-sync.ts --file inp.json[.gz] an inputs file (the shape of Code.gs readInputs_)
// The inputs replace the sheet's rows before; the engine then runs once and prints the report day's summary.
// Since Beda 09-12 (card: papers are recorded in the app only) the app is the source: once rows were recorded in the
// app the sync refuses, as a sheet typed on the same days would count them twice. --force takes it anyway.
// The MTR rows are the hourly MTR sync's (docs/features/23-mtr-sync.md): they stay as they are, the inputs' own 'mtr'
// rows not taken, unless --replace-mtr is given (then the sync's watermark becomes the read time: the sheet's read, or
// the file's last change).
import { readFileSync, statSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { prisma } from "../lib/db";
import { ENG, type TrackInputs } from "../lib/tracking/engine";
import { isoOf } from "../lib/tracking/views";

async function main() {
  const [flag, path] = process.argv.slice(2);
  let inp: TrackInputs, readAt: Date;
  if (flag === "--file" && path) {
    readAt = statSync(path).mtime;
    const buf = readFileSync(path);
    inp = JSON.parse((path.endsWith(".gz") ? gunzipSync(buf) : buf).toString("utf8"));
  } else if (flag === "--sheet") {
    const { readSheetInputs } = await import("../lib/server/tracking");
    readAt = new Date();
    inp = await readSheetInputs();
  } else {
    console.error("usage: tsx scripts/tracking-sync.ts --sheet | --file <inputs.json[.gz]> [--replace-mtr] [--force]");
    process.exit(1);
  }
  const appRows = await prisma.trackRow.count({ where: { origin: "app" } });
  if (appRows && !process.argv.includes("--force")) {
    console.error(`${appRows} rows were recorded in the app: the app is the source now (Beda 09-12), so the sheet is not taken again. Add --force to take it anyway (its rows are added beside the app's: the same paper in both is counted twice).`);
    process.exit(1);
  }
  const { saveInputs } = await import("../lib/server/tracking");
  const replaceMtr = process.argv.includes("--replace-mtr");
  const saved = await saveInputs(inp, flag === "--sheet" ? "sheet" : "file", "tracking-sync", { replaceMtr, mtrReadAt: readAt });
  if (saved.appRows) console.log(`${saved.appRows} rows recorded in the app kept beside them`);
  console.log(replaceMtr ? `MTR rows replaced by the inputs' ${inp.mtr.length} (the MTR sync takes rows read after ${readAt.toISOString()})` : `${saved.mtrKept} MTR rows of the MTR sync kept (the inputs' own not taken: --replace-mtr to take them)`);
  const out = ENG.computeAll(inp); // the inputs as given: with the MTR rows kept, the app's report may differ from it
  console.log(`${saved.rows} rows taken (engine ${ENG.VER}); report day ${inp.rd === "" ? "-" : isoOf(inp.rd)}, ${inp.shift}`);
  console.log("summary (open, completed, in progress, delayed, qty, done, ach):", JSON.stringify(out.dr.summary));
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); }).finally(() => prisma.$disconnect());
