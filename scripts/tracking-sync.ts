// Takes the tracking engine's inputs into the app's database (app cutover from the planning sheet, S1):
//   npx tsx scripts/tracking-sync.ts --sheet            read the planning sheet now (needs GOOGLE_SA_KEY)
//   npx tsx scripts/tracking-sync.ts --file inp.json[.gz] an inputs file (the shape of Code.gs readInputs_)
// The inputs replace the sheet's rows before; the engine then runs once and prints the report day's summary.
// Since Beda 09-12 (card: papers are recorded in the app only) the app is the source: once rows were recorded in the
// app the sync refuses, as a sheet typed on the same days would count them twice. --force takes it anyway.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { prisma } from "../lib/db";
import { ENG, type TrackInputs } from "../lib/tracking/engine";
import { isoOf } from "../lib/tracking/views";

async function main() {
  const [flag, path] = process.argv.slice(2);
  let inp: TrackInputs;
  if (flag === "--file" && path) {
    const buf = readFileSync(path);
    inp = JSON.parse((path.endsWith(".gz") ? gunzipSync(buf) : buf).toString("utf8"));
  } else if (flag === "--sheet") {
    const { readSheetInputs } = await import("../lib/server/tracking");
    inp = await readSheetInputs();
  } else {
    console.error("usage: tsx scripts/tracking-sync.ts --sheet | --file <inputs.json[.gz]>");
    process.exit(1);
  }
  const appRows = await prisma.trackRow.count({ where: { origin: "app" } });
  if (appRows && !process.argv.includes("--force")) {
    console.error(`${appRows} rows were recorded in the app: the app is the source now (Beda 09-12), so the sheet is not taken again. Add --force to take it anyway (its rows are added beside the app's papers: the same paper in both is counted twice). Plan orders added or changed in the app, and rows voided or fixed on the Log, refuse the reload even with --force.`);
    process.exit(1);
  }
  const { saveInputs } = await import("../lib/server/tracking");
  const saved = await saveInputs(inp, flag === "--sheet" ? "sheet" : "file", "tracking-sync");
  if (saved.appRows) console.log(`${saved.appRows} rows recorded in the app kept beside them`);
  const out = ENG.computeAll(inp);
  console.log(`${saved.rows} rows taken (engine ${ENG.VER}); report day ${inp.rd === "" ? "-" : isoOf(inp.rd)}, ${inp.shift}`);
  console.log("summary (open, completed, in progress, delayed, qty, done, ach):", JSON.stringify(out.dr.summary));
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); }).finally(() => prisma.$disconnect());
