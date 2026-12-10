import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect } from "vitest";

// The guards' shared walker and ratchet (#280, #281; docs/testing.md). A ratchet stores today's count of an old pattern
// per file in tests/guards/baseline/<suite>.json and fails when a count rises or a new file brings the pattern in, so
// the old code is not blocked while it moves to the standard, but no new debt gets in. A lower count lowers the
// baseline in the working tree (commit it); in CI a baseline above the code fails, so it is never left loose.

export const ROOT = path.resolve(__dirname, "../..");
const BASELINE_DIR = path.join(__dirname, "baseline");
const SOURCE = /\.(ts|tsx|mts|mjs|js|css)$/;

/** The app's own source files under `dirs` (repo-relative, `/`-separated): no tests, no generated or vendored code. */
export function sourceFiles(dirs: readonly string[], ext: RegExp = SOURCE): string[] {
  const walk = (rel: string): string[] => {
    const full = path.join(ROOT, rel);
    let entries;
    try {
      entries = readdirSync(full, { withFileTypes: true });
    } catch {
      return existsSync(full) && ext.test(rel) ? [rel] : [];
    }
    return entries.flatMap((e) => {
      const child = `${rel}/${e.name}`;
      if (e.isDirectory()) return e.name === "node_modules" || e.name.startsWith(".") || e.name === "dist" ? [] : walk(child);
      return ext.test(e.name) && !/\.test\.|\.generated\.|\.d\.ts$/.test(e.name) ? [child] : [];
    });
  };
  return dirs.flatMap(walk).sort();
}

const cache = new Map<string, string>();
/** A file's text with its comments removed (a `//` after `:` or a quote is kept, so URLs and strings survive). */
export function code(file: string): string {
  let text = cache.get(file);
  if (text === undefined) {
    text = readFileSync(path.join(ROOT, file), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
      .replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
    cache.set(file, text);
  }
  return text;
}

export const isClient = (file: string) => /^\s*["']use client["']/.test(code(file));

/** Matches of `re` (global) in each file's code, files with none left out. */
export function countIn(files: readonly string[], re: RegExp | ((text: string, file: string) => number)): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of files) {
    const n = typeof re === "function" ? re(code(f), f) : (code(f).match(re) ?? []).length;
    if (n > 0) out[f] = n;
  }
  return out;
}

type Baseline = Record<string, Record<string, number>>;
const sorted = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
const baselineFile = (suite: string) => path.join(BASELINE_DIR, `${suite}.json`);
function readBaseline(suite: string): Baseline | null {
  const f = baselineFile(suite);
  return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null;
}
function writeBaseline(suite: string, check: string, counts: Record<string, number>) {
  const all = readBaseline(suite) ?? {};
  all[check] = sorted(counts);
  mkdirSync(BASELINE_DIR, { recursive: true });
  writeFileSync(baselineFile(suite), JSON.stringify(Object.fromEntries(Object.entries(all).sort(([a], [b]) => a.localeCompare(b))), null, 2) + "\n");
}

/** Fails when any file's count of `check` is above its baseline; lowers the baseline when counts fell (fails in CI). */
export function ratchet(suite: string, check: string, counts: Record<string, number>, rule: string) {
  const ci = !!process.env.CI;
  const base = readBaseline(suite)?.[check];
  if (!base || process.env.RATCHET_WRITE) {
    expect(ci && !base, `no baseline for ${suite} / ${check}: run the guard once and commit tests/guards/baseline/${suite}.json`).toBe(false);
    writeBaseline(suite, check, counts);
    return;
  }
  const rose = Object.entries(counts).filter(([f, n]) => n > (base[f] ?? 0)).map(([f, n]) => `${f}: ${base[f] ?? 0} -> ${n}`);
  expect(rose, `${rule}\nNew instances of an old pattern (${suite} / ${check}); use the standard instead:`).toEqual([]);
  const fell = Object.entries(base).filter(([f, n]) => (counts[f] ?? 0) < n);
  if (fell.length === 0) return;
  expect(ci, `${suite} / ${check} went down (good): commit the lowered tests/guards/baseline/${suite}.json (\`npx vitest run tests/guards\` writes it). ${fell.map(([f]) => f).join(", ")}`).toBe(false);
  writeBaseline(suite, check, Object.fromEntries(Object.entries(base).map(([f, n]) => [f, Math.min(n, counts[f] ?? 0)]).filter(([, n]) => (n as number) > 0)));
}
