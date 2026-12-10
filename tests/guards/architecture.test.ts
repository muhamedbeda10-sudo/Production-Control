import { describe, expect, it } from "vitest";
import { code, countIn, isClient, ratchet, sourceFiles } from "./ratchet";

// Where logic lives (docs/architecture.md, #280): each layer imports only the layers below it. A ratchet per rule:
// today's count per file may only go down. ESLint warns on the same imports (eslint.config.mjs).

const UI = sourceFiles(["app", "components"], /\.(ts|tsx)$/);
const LIB = sourceFiles(["lib"], /\.(ts|tsx)$/);
const ALL = [...UI, ...LIB, ...sourceFiles(["scripts", "proxy.ts"], /\.(ts|tsx|mts|mjs)$/)];

/** Value imports (not `import type`) of a module matching `from`. */
const valueImports = (from: string) => new RegExp(String.raw`^\s*import\s+(?!type\b)[^;]*?from\s+["']${from}["']`, "gm");
const PRISMA = valueImports(String.raw`(?:@prisma/client|@/lib/db)`);
const ENGINE = valueImports(String.raw`@/lib/tracking/engine(?:/[^"']*)?`);
const UP_FROM_DOMAIN = valueImports(String.raw`(?:@/lib/server/[^"']+|@/lib/db|@prisma/client|@/lib/tracking/[^"']+|@/components/[^"']+|@/app/[^"']+|server-only)`);
/** An import that leaves lib/tracking/engine: an alias, or a relative path climbing out of it. */
function leavesEngine(text: string, file: string): number {
  const depth = file.split("/").length - 4; // lib/tracking/engine/x.ts -> 0, lib/tracking/engine/inputs/x.ts -> 1
  return [...text.matchAll(/^\s*import\s+(?!type\b)[^;]*?from\s+["']([^"']+)["']/gm)]
    .filter(([, spec]) => spec.startsWith("@/") || (spec.startsWith("../") && spec.split("/").filter((s) => s === "..").length > depth)).length;
}

describe("layer boundaries (docs/architecture.md)", () => {
  it("screens and components never touch Prisma or lib/db (they call server actions and feeds)", () => {
    ratchet("architecture", "prisma-in-ui", countIn(UI, PRISMA), "app/ and components/ read data through lib/server, never Prisma.");
  });

  it("client code imports engine types only, never its values (the engine runs on the server)", () => {
    ratchet("architecture", "engine-in-client", countIn(UI.filter(isClient), ENGINE), "A \"use client\" file may `import type` from the engine only.");
  });

  it("lib/domain stays pure: no server, database, tracking, UI or server-only imports", () => {
    ratchet("architecture", "domain-imports-up", countIn(LIB.filter((f) => f.startsWith("lib/domain/")), UP_FROM_DOMAIN), "lib/domain imports lib/domain only.");
  });

  it("the engine imports nothing from outside itself", () => {
    ratchet("architecture", "engine-imports-out", countIn(LIB.filter((f) => f.startsWith("lib/tracking/engine/")), leavesEngine), "lib/tracking/engine is self-contained.");
  });

  it("no hand-written line unions (\"TR\" | \"LV\"): a line is a PRODUCT_LINES entry", () => {
    ratchet("architecture", "line-unions", countIn(ALL, /(["'])(?:TR|LV|TX|MB)\1\s*\|\s*(["'])(?:TR|LV|TX|MB)\2/g), "Use ProductLine from lib/domain/lines.ts.");
  });

  it("nobody outside the engine reads logIJ (its text); figures come from out.result by name", () => {
    ratchet("architecture", "logij-outside-engine", countIn(ALL.filter((f) => !f.startsWith("lib/tracking/engine/")), /\blogIJ\b/g), "Read the engine's result by name (#277).");
  });

  it("the scan sees the code (sanity)", () => {
    expect(UI.length).toBeGreaterThan(150);
    expect(code("lib/tracking/engine/index.ts")).toMatch(/ENG/);
    expect(leavesEngine('import { a } from "../values";\nimport { b } from "../../x";', "lib/tracking/engine/inputs/t.ts")).toBe(1);
    expect(countIn(["components/DataTable.tsx"], PRISMA)).toEqual({});
  });
});
