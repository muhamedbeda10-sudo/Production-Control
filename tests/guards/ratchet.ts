import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

// The guards' shared walker and ratchet (#280, #281; docs/testing.md). A ratchet stores today's count of an old pattern
// per file in tests/guards/baseline/<suite>.json and fails when a count rises or a new file brings the pattern in, so
// the old code is not blocked while it moves to the standard, but no new debt gets in. A lower count lowers the
// baseline in the working tree (commit it); in CI a baseline above the code fails, so it is never left loose.

export const ROOT = path.resolve(__dirname, "../..");
const BASELINE_DIR = path.join(__dirname, "baseline");

/** Files under `dirs` whose name matches `ext` (repo-relative, `/`-separated), outside node_modules, dot folders and dist. */
export function filesIn(dirs: readonly string[], ext: RegExp): string[] {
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
      return ext.test(e.name) ? [child] : [];
    });
  };
  return dirs.flatMap(walk).sort();
}

/** The app's own source files under `dirs`: no tests, no generated or vendored code. */
export const sourceFiles = (dirs: readonly string[], ext = /\.(ts|tsx)$/) => filesIn(dirs, ext).filter((f) => !/\.test\.|\.generated\.|\.d\.ts$/.test(f));

// a string (kept whole, so a `//` or `/*` inside it stays) or a comment (blanked; newlines kept, so line numbers hold)
const STRING_OR_COMMENT = /("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
const blankComments = (text: string) => text.replace(STRING_OR_COMMENT, (m, str) => str ?? m.replace(/[^\n]/g, " "));

const memo = <T>(fn: (key: string) => T) => {
  const cache = new Map<string, T>();
  return (key: string): T => {
    if (!cache.has(key)) cache.set(key, fn(key));
    return cache.get(key)!;
  };
};
/** A file's text (repo-relative path). */
export const raw = memo((file) => readFileSync(path.join(ROOT, file), "utf8"));
/** A file's text with its comments blanked. */
export const code = memo((file) => blankComments(raw(file)));
/** A file's syntax tree. */
export const ast = memo((file) => ts.createSourceFile(file, raw(file), ts.ScriptTarget.Latest, true, /\.tsx$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS));

export const isClient = (file: string) => /^\s*["']use client["']/.test(code(file));
/** A module of server actions: in the browser each export is a reference, so nothing it imports is bundled there. */
export const isServerActions = (file: string) => /^\s*["']use server["']/.test(code(file));

/** The repo file an import names (`@/…` or relative; a package: null). */
export function resolveImport(from: string, spec: string): string | null {
  const base = spec.startsWith("@/") ? spec.slice(2) : spec.startsWith(".") ? path.posix.join(path.posix.dirname(from), spec) : null;
  if (base === null) return null;
  return [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find((f) => /\.tsx?$/.test(f) && existsSync(path.join(ROOT, f))) ?? null;
}

/** Every module a file loads at run time (`import`, `import "x"`, `export … from`, `import("x")`); an import of types
 *  only (`import type`, or every name marked `type`) is left out, as ESLint's allowTypeImports does. */
export const valueImports = memo((file): string[] => {
  const specs: string[] = [];
  const typeOnly = (c: ts.ImportClause | undefined) =>
    !!c && (c.isTypeOnly || (!c.name && !!c.namedBindings && ts.isNamedImports(c.namedBindings) && c.namedBindings.elements.length > 0 && c.namedBindings.elements.every((e) => e.isTypeOnly)));
  const visit = (n: ts.Node) => {
    if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier) && !typeOnly(n.importClause)) specs.push(n.moduleSpecifier.text);
    else if (ts.isExportDeclaration(n) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier) && !n.isTypeOnly) specs.push(n.moduleSpecifier.text);
    else if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword && n.arguments[0] && ts.isStringLiteral(n.arguments[0])) specs.push(n.arguments[0].text);
    ts.forEachChild(n, visit);
  };
  visit(ast(file));
  return specs;
});

/** The text people read in a file: JSX text, and string literals that hold a space (labels and sentences, not keys or
 *  class names). */
export const visibleText = memo((file): string[] => {
  const out: string[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isJsxText(n) && /[A-Za-z]/.test(n.text)) out.push(n.text.trim());
    else if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateLiteralToken(n))
      && / /.test(n.text) && /[A-Za-z]{2}/.test(n.text) && !(ts.isJsxAttribute(n.parent) && n.parent.name.getText() === "className")) out.push(n.text);
    ts.forEachChild(n, visit);
  };
  visit(ast(file));
  return out;
});

/** Does an import in `file` reach outside the folder `dir` (an alias, or a relative path climbing out)? */
export function leaves(dir: string, file: string, spec: string): boolean {
  if (spec.startsWith("@/")) return !path.posix.normalize(spec.slice(2)).startsWith(dir + "/");
  if (!spec.startsWith(".")) return false;
  return !path.posix.join(path.posix.dirname(file), spec).startsWith(dir + "/");
}

/** What a check counts in a file: matches of a global regex in its code, or a function of the file. */
export type Matcher = RegExp | ((file: string) => number);

/** Each file's count (files with none left out). */
export function countIn(files: readonly string[], m: Matcher): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of files) {
    const n = typeof m === "function" ? m(f) : (code(f).match(m) ?? []).length;
    if (n > 0) out[f] = n;
  }
  return out;
}

type Counts = Record<string, number>;
const sorted = <T>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
const baselineFile = (suite: string) => path.join(BASELINE_DIR, `${suite}.json`);
const baselines = memo((suite): Record<string, Counts> => (existsSync(baselineFile(suite)) ? JSON.parse(readFileSync(baselineFile(suite), "utf8")) : {}));
function writeBaseline(suite: string, check: string, counts: Counts) {
  const all = baselines(suite);
  all[check] = sorted(counts);
  mkdirSync(BASELINE_DIR, { recursive: true });
  writeFileSync(baselineFile(suite), JSON.stringify(sorted(all), null, 2) + "\n");
}

/** Fails when any file's count of `check` is above its baseline; lowers the baseline when counts fell (fails in CI). */
export function ratchet(suite: string, check: string, counts: Counts, rule: string) {
  const ci = !!process.env.CI, base = baselines(suite)[check];
  if (!base || process.env.RATCHET_WRITE) {
    expect(ci && !base, `no baseline for ${suite} / ${check}: run the guard once and commit tests/guards/baseline/${suite}.json`).toBe(false);
    writeBaseline(suite, check, counts);
    return;
  }
  const rose = Object.entries(counts).filter(([f, n]) => n > (base[f] ?? 0)).map(([f, n]) => `${f}: ${base[f] ?? 0} -> ${n}`);
  expect(rose, `${rule}\nNew instances of an old pattern (${suite} / ${check}); use the standard instead:`).toEqual([]);
  const fell = Object.keys(base).filter((f) => (counts[f] ?? 0) < base[f]);
  if (fell.length === 0) return;
  expect(ci, `${suite} / ${check} went down (good): commit the lowered tests/guards/baseline/${suite}.json (\`npx vitest run tests/guards\` writes it). ${fell.join(", ")}`).toBe(false);
  writeBaseline(suite, check, counts); // nothing rose, so today's counts are the lower baseline
}

/** One test per check of a suite: `check(name, files, matcher, rule)`. */
export const guard = (suite: string) => (check: string, files: readonly string[], m: Matcher, rule: string) =>
  it(`${check}: ${rule}`, () => ratchet(suite, check, countIn(files, m), rule));
