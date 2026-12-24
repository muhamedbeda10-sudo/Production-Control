import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// A component that calls a client-only hook is a client component: rendered from a server page without the directive it
// fails only at run time, in production (Nov 2026). Lint and the types do not catch that; this does.
const HOOKS = ["useConfirm(", "useToast(", "useAddress(", "useRowWork("];

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith(".tsx")) out.push(p);
  }
  return out;
}

describe("client-only hooks", () => {
  it("every component that calls a client-only hook is marked \"use client\"", () => {
    const offenders = [...walk("components"), ...walk("app")]
      .filter((p) => {
        const src = readFileSync(p, "utf8");
        return HOOKS.some((h) => src.includes(h)) && !/^\s*(\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*["']use client["']/.test(src);
      });
    expect(offenders).toEqual([]);
  });
});
