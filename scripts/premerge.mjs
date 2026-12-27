#!/usr/bin/env node
// npm run check:premerge — the Definition of done's checks, one command (#279; .github/pull_request_template.md).
// Nothing runs on GitHub for `dev`, so every branch runs this before its merge; CI on master runs the same (ci.yml).
//
//   1. the generated files (AI schema text, Prisma client), once;
//   2. side by side: types, lint (errors fail, the standards' warnings do not), the unit suite (the locks, the
//      guards' ratchets in tests/guards, the engine time budget) — the package.json scripts, with --ignore-scripts so their pre-scripts do not generate the files again;
//   3. then the production build (next build) and the first-load JS budget per route (scripts/bundle-budget.mjs,
//      docs/performance.md 3; #291), after the checks so the build does not share the CPUs with the engine budget;
//   4. alongside 2, when the branch changes planner/ (against origin/dev, uncommitted files included): the planner's
//      Python suites one after another, and its web checks when planner/97_App/web changed (keep in step with
//      planner-image.yml).
//
// Flags: --ci (CI has generated the files and checks the planner in planner-image.yml), --no-planner, --planner (run
// the planner suites whatever changed, --ci included), --no-build (skip 3: the build and the bundle budget; skipped
// too when a check of 2 failed). Python:
// PLANNER_PYTHON, else python3; it needs planner/requirements.txt + pytest.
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

/** Runs checks (side by side, or one after another with `serial`); resolves to their results. */
async function runChecks(checks, { serial = false } = {}) {
  const one = async ([name, cmd, opts]) => ({ name, ...(await sh(cmd, opts)) });
  if (!serial) return Promise.all(checks.map(one));
  const results = [];
  for (const c of checks) results.push(await one(c));
  return results;
}

/** Prints each check's result (its log in a group in CI); returns the names that failed. */
function report(results) {
  for (const { name, code, log } of results) {
    const ok = code === 0;
    if (ci) {
      console.log(`::group::${name} — ${ok ? "passed" : "FAILED"}\n${log.trimEnd()}\n::endgroup::`);
      if (!ok) console.log(`::error::${name} failed (open its group above)`);
    } else {
      console.log(`\n── ${name}: ${ok ? "passed" : "FAILED"} ──`);
      if (!ok) console.log(log.trimEnd());
    }
  }
  return results.filter((r) => r.code !== 0).map((r) => r.name);
}

const git = (...a) => (spawnSync("git", a, { encoding: "utf8" }).stdout ?? "").trim();
/** Files this branch changes against dev, committed or not (null when git cannot tell: no origin/dev nor dev). */
function changed() {
  const base = git("merge-base", "HEAD", "origin/dev") || git("merge-base", "HEAD", "dev");
  if (!base) return null;
  return [...git("diff", "--name-only", base).split("\n"), ...git("ls-files", "--others", "--exclude-standard").split("\n")].filter(Boolean);
}

if (!ci) {
  console.log("Generating the AI schema text and the Prisma client…");
  for (const cmd of ["npm run -s generate", "npx prisma generate"]) {
    const r = await sh(cmd);
    if (r.code !== 0) { console.log(r.log); process.exit(1); }
  }
}

const force = args.has("--planner");
const files = force || ci || args.has("--no-planner") ? [] : changed();
if (files === null) console.log("\n!! Cannot tell what this branch changes (no origin/dev): if it touches planner/, run again with --planner.");
const touches = (prefix) => force || !!files?.some((f) => f.startsWith(prefix));

const app = "planner/97_App", py = process.env.PLANNER_PYTHON || "python3";
const web = `${existsSync(`${app}/web/node_modules`) ? "" : "npm ci --no-audit --no-fund && "}node tools/source-hash.mjs --check && npm run lint && npm run typecheck && npm test`;
const plannerRun = !touches("planner/") ? Promise.resolve([]) : Promise.all([
  // one after another: the suites share files on disk
  runChecks(["tests", "engine/plan_build/tests", "engine/scheduler/tests"].map((t) => [`planner ${t}`, `${py} -m pytest -q ${t}`, { cwd: app }]), { serial: true }),
  touches(`${app}/web/`) ? runChecks([["planner web", web, { cwd: `${app}/web` }]]) : [],
]).then((r) => r.flat());

const appResults = await runChecks(["typecheck", "lint", "test:run"].map((s) => [s, `npm run -s --ignore-scripts ${s}`]));
const plannerResults = await plannerRun;
// the budget reads the build's manifests, so it runs only on a build that passed; no build when a check already failed
const checksFailed = [...appResults, ...plannerResults].some((r) => r.code !== 0);
const buildResults = args.has("--no-build") || checksFailed ? [] : await runChecks([["build + bundle budget", "npx next build && node scripts/bundle-budget.mjs"]]);
const failed = report([...appResults, ...plannerResults, ...buildResults]);

console.log(failed.length ? `\ncheck:premerge FAILED: ${failed.join(", ")}` : `\ncheck:premerge passed${plannerResults.length ? " (planner included)" : ""}.`);
process.exitCode = failed.length ? 1 : 0; // not process.exit: it cuts a long log short before the failure's name
