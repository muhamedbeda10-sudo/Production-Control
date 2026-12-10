#!/usr/bin/env node
// npm run check:premerge — the Definition of done's checks, one command (#279; .github/pull_request_template.md).
// Nothing runs on GitHub for `dev`, so every branch runs this before its merge; CI on master runs the same (ci.yml).
//
//   1. the generated files (AI schema text, Prisma client), once;
//   2. side by side: types (tsc), lint (ESLint: errors fail, the standards' warnings do not), the unit suite (vitest:
//      the three locks, the guards' ratchets in tests/guards, the engine time budget) and the AI reference evaluations;
//   3. when the branch changes planner/ (against origin/dev): the planner's Python suites, as planner-image.yml runs
//      them, and the planner's web checks when planner/97_App/web changed.
//
// Flags: --ci (CI has generated the files and checks the planner in planner-image.yml), --no-planner, --planner (run
// the planner suites whatever changed). Python: PLANNER_PYTHON, else python3; it needs planner/requirements.txt + pytest.
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

const args = new Set(process.argv.slice(2));
const ci = args.has("--ci");
const sh = (cmd, opts = {}) => new Promise((done) => {
  const out = [];
  const p = spawn(cmd, { shell: true, ...opts });
  p.stdout.on("data", (d) => out.push(d));
  p.stderr.on("data", (d) => out.push(d));
  p.on("close", (code) => done({ code, log: Buffer.concat(out).toString() }));
});

/** Runs checks side by side; prints each one's log in a group; resolves to the names that failed. */
async function together(checks) {
  const results = await Promise.all(checks.map(async ([name, cmd, opts]) => ({ name, ...(await sh(cmd, opts)) })));
  for (const r of results) {
    const ok = r.code === 0;
    console.log(ci ? `::group::${r.name} — ${ok ? "passed" : "FAILED"}` : `\n── ${r.name}: ${ok ? "passed" : "FAILED"} ──`);
    if (!ok || ci) console.log(r.log.trimEnd());
    if (ci) console.log("::endgroup::");
  }
  return results.filter((r) => r.code !== 0).map((r) => r.name);
}

/** Files this branch changes against dev (empty when git cannot tell, e.g. no origin/dev). */
function changed() {
  const base = spawnSync("git", ["merge-base", "HEAD", "origin/dev"], { encoding: "utf8" }).stdout.trim();
  if (!base) return [];
  const diff = spawnSync("git", ["diff", "--name-only", base], { encoding: "utf8" }).stdout;
  return diff.split("\n").filter(Boolean);
}

if (!ci) {
  console.log("Generating the AI schema text and the Prisma client…");
  for (const cmd of ["npx tsx scripts/gen-ai-schema.ts", "npx prisma generate"]) {
    const r = await sh(cmd);
    if (r.code !== 0) { console.log(r.log); process.exit(1); }
  }
}

const failed = await together([
  ["types", "npx tsc --noEmit"],
  ["lint", "npx eslint --cache --cache-strategy content ."],
  ["tests", "npx vitest run"],
  ["ai evaluations", "npx vitest run --config vitest.ai-eval.config.mts"],
]);

const files = changed();
const planner = !ci && !args.has("--no-planner") && (args.has("--planner") || files.some((f) => f.startsWith("planner/")));
if (planner) {
  const py = process.env.PLANNER_PYTHON || "python3";
  const app = "planner/97_App";
  const pyChecks = ["tests", "engine/plan_build/tests", "engine/scheduler/tests"].map((t) => [`planner ${t}`, `${py} -m pytest -q ${t}`, { cwd: app }]);
  failed.push(...(await together(pyChecks)));
  if (args.has("--planner") || files.some((f) => f.startsWith(`${app}/web/`))) {
    if (!existsSync(`${app}/web/node_modules`)) await sh("npm ci --no-audit --no-fund", { cwd: `${app}/web` });
    failed.push(...(await together([["planner web", "node tools/source-hash.mjs --check && npm run lint && npm run typecheck && npm test", { cwd: `${app}/web` }]])));
  }
}

console.log(failed.length ? `\ncheck:premerge FAILED: ${failed.join(", ")}` : `\ncheck:premerge passed${planner ? " (planner included)" : ""}.`);
process.exit(failed.length ? 1 : 0);
