import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { linePermKey, PERM_KEYS, planPermKey, shiftPermKey } from "@/lib/domain/permissions";

// Every key a gate checks is one the owner can tick (#271, audit PERM-1): a key outside the catalogue is silently an
// admin's alone (hasPerm), so nobody else could ever be given it. Read from the code itself — the literals passed to
// requirePerm / hasPerm and the key constants — and from the per-line and per-department key builders.

const ROOT = join(__dirname, "..");
function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files(p, out);
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}
const SOURCE = ["app", "lib", "components"].flatMap((d) => files(join(ROOT, d))).map((p) => [p.slice(ROOT.length + 1), readFileSync(p, "utf8")] as const);

/** The keys the code names: `requirePerm("k")`, `hasPerm(x, "k")`, and constants `X_PERM = "k"` / `KEY = "k"` / `IMPORT = "k"`. */
function gateLiterals(): { where: string; key: string }[] {
  const out: { where: string; key: string }[] = [];
  const res = [/requirePerm\(\s*"([^"]+)"/g, /hasPerm\(\s*[\w.]+\s*,\s*"([^"]+)"/g, /\b(?:\w+_PERM|KEY|IMPORT)\s*=\s*"([^"]+)"/g];
  for (const [where, text] of SOURCE) for (const re of res) for (const m of text.matchAll(re)) out.push({ where, key: m[1] });
  return out;
}

describe("the gates' keys", () => {
  it("finds the gates in the code", () => {
    // the gates move onto the access matrix (#272, #634), whose keys lib/domain/access.test.ts holds to the catalogue
    expect(gateLiterals().length).toBeGreaterThan(4);
  });
  it("names only keys in the catalogue", () => {
    for (const { where, key } of gateLiterals()) expect(PERM_KEYS.has(key), `${where}: "${key}"`).toBe(true);
  });
  it("builds only catalogue keys for every line's jobs and every department's shift log", () => {
    for (const line of ["TR", "LV", "MB"]) for (const job of ["import", "closeout"] as const) expect(PERM_KEYS.has(linePermKey(line, job)), `${line} ${job}`).toBe(true);
    for (const plan of ["TX", "LV", "MB"] as const) expect(PERM_KEYS.has(planPermKey(plan)), plan).toBe(true);
    for (const dept of ["Cut", "Welding", "ShotBlast", "Painting", "Punching", "Bending", "PaintingLV"]) expect(PERM_KEYS.has(shiftPermKey(dept)), dept).toBe(true);
  });
});
