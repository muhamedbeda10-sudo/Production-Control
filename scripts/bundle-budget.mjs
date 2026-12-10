#!/usr/bin/env node
// node scripts/bundle-budget.mjs [--write] — the first-load JS budget (docs/performance.md 3, #291), run after
// `next build` (npm run check:premerge runs both).
//
// A route's first-load JS = the app's root chunks (.next/build-manifest.json rootMainFiles) + every chunk its page
// tree loads (the entryJSFiles of .next/server/app/<route>/page_client-reference-manifest.js), each gzipped (level 9,
// as Next counted it). Budget: 250 kB per route, 300 kB for the Plan Tracker and the assistant. A route over its
// budget when the baseline was taken is an exception that may only shrink: its limit is its baseline figure.
// The baseline (tests/guards/baseline/bundleBudget.json) records every route; --write re-takes it, and refuses to
// raise an exception (raising a budget needs an ADR, docs/performance.md 5).
//
// It also fails when a client chunk carries the engine's core (its version string, lib/tracking/engine/core.ts): the
// browser gets engine constants from the engine's inner files only (docs/architecture.md; tests/guards/clientBundle).
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { gzipSync } from "node:zlib";

const ROOT = path.resolve(import.meta.dirname, "..");
const NEXT = path.join(ROOT, ".next");
const BASELINE = path.join(ROOT, "tests/guards/baseline/bundleBudget.json");
const KB = 1000;
const BUDGET = 250;
const WIDER = { "/tracker": 300, "/ai": 300 }; // the Plan Tracker and the assistant (docs/performance.md 3)
const NOISE = 0.5; // kB an exception may move by with no change of its own (chunk names are hashes, gzip shifts a little)
const write = process.argv.includes("--write");

if (!existsSync(path.join(NEXT, "build-manifest.json"))) {
  console.error("bundle-budget: no .next build here; run `next build` first.");
  process.exit(1);
}

/** The page manifests of the build: [route, manifest file]. */
function pages(dir = path.join(NEXT, "server/app"), rel = "") {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.isDirectory()) return pages(path.join(dir, e.name), `${rel}/${e.name}`);
    return e.name === "page_client-reference-manifest.js" ? [[rel || "/", path.join(dir, e.name)]] : [];
  });
}

/** The chunks a page tree loads first (its layouts, error and not-found boundaries, and the page). */
function entryChunks(file) {
  const ctx = {};
  ctx.globalThis = ctx;
  vm.runInNewContext(readFileSync(file, "utf8"), ctx);
  return Object.values(ctx.__RSC_MANIFEST).flatMap((m) => Object.values(m.entryJSFiles ?? {}).flat());
}

const gz = new Map();
const gzSize = (chunk) => {
  if (!gz.has(chunk)) gz.set(chunk, gzipSync(readFileSync(path.join(NEXT, chunk)), { level: 9 }).length);
  return gz.get(chunk);
};
const engineVer = /const VER = ['"]([^'"]+)['"]/.exec(readFileSync(path.join(ROOT, "lib/tracking/engine/core.ts"), "utf8"))?.[1];
if (!engineVer) {
  console.error("bundle-budget: cannot read the engine's VER in lib/tracking/engine/core.ts (the core's marker in a chunk).");
  process.exit(1);
}
const carriesEngine = new Map();
const hasEngine = (chunk) => {
  if (!carriesEngine.has(chunk)) carriesEngine.set(chunk, readFileSync(path.join(NEXT, chunk), "utf8").includes(engineVer));
  return carriesEngine.get(chunk);
};

const root = JSON.parse(readFileSync(path.join(NEXT, "build-manifest.json"), "utf8")).rootMainFiles ?? [];
const sizes = Object.fromEntries(pages().sort(([a], [b]) => a.localeCompare(b)).map(([route, file]) => {
  const chunks = [...new Set([...root, ...entryChunks(file)])];
  const engineChunks = chunks.filter(hasEngine);
  return [route, { kb: Math.round(chunks.reduce((s, c) => s + gzSize(c), 0) / KB * 10) / 10, engineChunks }];
}));

const first = !existsSync(BASELINE); // the first baseline takes the routes as they are
const old = first ? { routes: {} } : JSON.parse(readFileSync(BASELINE, "utf8"));
const budgetOf = (route) => WIDER[route] ?? BUDGET;
/** A route's limit: its budget, or its baseline figure when that was over the budget (an exception, may only shrink). */
const limitOf = (route) => {
  const was = old.routes[route] ?? 0;
  return was > budgetOf(route) ? Math.round((was + NOISE) * 10) / 10 : budgetOf(route);
};

const failures = [], shrunk = [];
console.log("route".padEnd(28), "first-load JS (gzip)".padStart(22), "limit".padStart(10));
for (const [route, { kb, engineChunks }] of Object.entries(sizes)) {
  const limit = limitOf(route);
  const mark = kb > limit ? "  OVER" : limit > budgetOf(route) ? "  (exception, may only shrink)" : "";
  console.log(route.padEnd(28), `${kb.toFixed(1)} kB`.padStart(22), `${limit.toFixed(1)} kB`.padStart(10) + mark);
  if (kb > limit) failures.push(`${route}: ${kb.toFixed(1)} kB over its ${limit} kB limit`);
  else if (limit > budgetOf(route) && kb < limit - 2 * NOISE) shrunk.push(route);
  if (engineChunks.length) failures.push(`${route}: the engine's core is in ${engineChunks.join(", ")} (client code imports engine types only)`);
}

if (shrunk.length && !write) console.log(`\nsmaller than their exception: ${shrunk.join(", ")}; lower the baseline with --write and commit it.`);

if (write) {
  const raised = first ? [] : Object.entries(sizes).filter(([r, { kb }]) => kb > limitOf(r));
  if (raised.length) {
    console.error(`\nbundle-budget --write refused: ${raised.map(([r]) => r).join(", ")} would go over budget (raising a budget needs an ADR).`);
    process.exit(1);
  }
  // an exception keeps its old figure when it grew within the noise: re-taking the baseline never raises one
  const routes = Object.fromEntries(Object.entries(sizes).map(([r, { kb }]) => [r, old.routes[r] > budgetOf(r) ? Math.min(kb, old.routes[r]) : kb]));
  writeFileSync(BASELINE, `${JSON.stringify({ takenAt: new Date().toISOString().slice(0, 10), unit: "kB gzip, first-load JS", routes }, null, 2)}\n`);
  console.log(`\nbaseline written: ${path.relative(ROOT, BASELINE)}`);
}

if (failures.length && !(write && first)) {
  console.error(`\nbundle-budget FAILED:\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
console.log(`\nbundle-budget passed (${Object.keys(sizes).length} routes).`);
