import { describe, expect, it } from "vitest";
import { code, countIn, isClient, leaves, ratchet, sourceFiles, valueImports } from "./ratchet";

// Where logic lives (docs/architecture.md, #280): each layer imports only the layers below it. A ratchet per rule:
// today's count per file may only go down. ESLint warns on the same imports (eslint.config.mjs).

const UI = sourceFiles(["app", "components"], /\.(ts|tsx)$/);
const LIB = sourceFiles(["lib"], /\.(ts|tsx)$/);
const ALL = [...UI, ...LIB, ...sourceFiles(["scripts", "proxy.ts"], /\.(ts|tsx|mts|mjs)$/)];

/** Run-time imports of a file whose module path matches `re`. */
const importing = (re: RegExp) => (text: string) => valueImports(text).filter((s) => re.test(s)).length;
const PRISMA = importing(/^(?:@prisma\/client|@\/lib\/db)$/);
const ENGINE = importing(/^@\/lib\/tracking\/engine(?:\/|$)/);
const DOMAIN_OUT = /^(?:@prisma\/client|server-only)$/;
/** lib/domain imports lib/domain only (and packages): no server, database, tracking, UI or server-only. */
const domainOut = (text: string, file: string) => valueImports(text).filter((s) => DOMAIN_OUT.test(s) || leaves("lib/domain", file, s)).length;
/** The engine imports nothing from outside itself (packages neither). */
const engineOut = (text: string, file: string) => valueImports(text).filter((s) => !s.startsWith(".") && !s.startsWith("@/") ? true : leaves("lib/tracking/engine", file, s)).length;

describe("layer boundaries (docs/architecture.md)", () => {
  it("screens and components never touch Prisma or lib/db (they call server actions and feeds)", () => {
    ratchet("architecture", "prisma-in-ui", countIn(UI, PRISMA), "app/ and components/ read data through lib/server, never Prisma.");
  });

  it("components and client pages import engine types only, never its values (the engine runs on the server)", () => {
    ratchet("architecture", "engine-in-client", countIn(UI.filter((f) => f.startsWith("components/") || isClient(f)), ENGINE), "A \"use client\" file may `import type` from the engine only.");
  });

  it("lib/domain stays pure: no server, database, tracking, UI or server-only imports", () => {
    ratchet("architecture", "domain-imports-up", countIn(LIB.filter((f) => f.startsWith("lib/domain/")), domainOut), "lib/domain imports lib/domain only.");
  });

  it("the engine imports nothing from outside itself", () => {
    ratchet("architecture", "engine-imports-out", countIn(LIB.filter((f) => f.startsWith("lib/tracking/engine/")), engineOut), "lib/tracking/engine is self-contained.");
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
    expect(engineOut('import { a } from "../values";\nimport { b } from "../../x";\nimport type { C } from "@/lib/z";', "lib/tracking/engine/inputs/t.ts")).toBe(1);
    expect(domainOut('import "server-only";\nexport { x } from "../server/x";\nconst m = await import("@/lib/db");\nimport { type P } from "@prisma/client";\nimport { d } from "./dates";', "lib/domain/t.ts")).toBe(3);
    expect(countIn(["components/DataTable.tsx"], PRISMA)).toEqual({});
  });
});
