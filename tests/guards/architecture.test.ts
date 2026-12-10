import { describe, expect, it } from "vitest";
import { code, guard, isClient, leaves, sourceFiles, valueImports } from "./ratchet";

// Where logic lives (docs/architecture.md, #280): each layer imports only the layers below it. A ratchet per rule:
// today's count per file may only go down. ESLint warns on the same imports (eslint.config.mjs).

const UI = sourceFiles(["app", "components"]);
const LIB = sourceFiles(["lib"]);
const ALL = [...UI, ...LIB, ...sourceFiles(["scripts", "proxy.ts"], /\.(ts|tsx|mts|mjs)$/)];

/** Run-time imports of a file whose module path matches `re`. */
const importing = (re: RegExp) => (file: string) => valueImports(file).filter((s) => re.test(s)).length;
/** lib/domain imports lib/domain only (and packages): no server, database, tracking, UI or server-only. */
const domainOut = (file: string) => valueImports(file).filter((s) => /^(?:@prisma\/client|server-only)$/.test(s) || leaves("lib/domain", file, s)).length;
/** The engine imports nothing from outside itself (packages neither), but the pure rules moved to lib/domain/rules/
 *  (docs/architecture.md; #276: a rule the screens share with the engine has one copy there). */
const engineOut = (file: string) => valueImports(file).filter((s) => !/^(?:\.|@\/)/.test(s) || (leaves("lib/tracking/engine", file, s) && leaves("lib/domain/rules", file, s))).length;
/** lib/domain/rules/ imports nothing at all: the engine reads it. */
const rulesOut = (file: string) => valueImports(file).length;

const check = guard("architecture");

describe("layer boundaries (docs/architecture.md)", () => {
  check("prisma-in-ui", UI, importing(/^(?:@prisma\/client|@\/lib\/db)$/), "app/ and components/ read data through lib/server, never Prisma or lib/db.");
  check("engine-in-client", UI.filter((f) => f.startsWith("components/") || isClient(f)), importing(/^@\/lib\/tracking\/engine(?:\/|$)/),
    "Components and \"use client\" pages import engine types only; the engine runs on the server.");
  check("domain-imports-up", LIB.filter((f) => f.startsWith("lib/domain/")), domainOut, "lib/domain stays pure: it imports lib/domain only.");
  check("engine-imports-out", LIB.filter((f) => f.startsWith("lib/tracking/engine/")), engineOut, "lib/tracking/engine imports nothing from outside itself but lib/domain/rules/.");
  check("rules-import-nothing", LIB.filter((f) => f.startsWith("lib/domain/rules/")), rulesOut, "lib/domain/rules/ imports nothing: the engine reads it.");
  check("line-unions", ALL, /(["'])(?:TR|LV|TX|MB)\1\s*\|\s*(["'])(?:TR|LV|TX|MB)\2/g, "No hand-written line unions: use ProductLine from lib/domain/lines.ts.");
  check("logij-outside-engine", ALL.filter((f) => !f.startsWith("lib/tracking/engine/")), /\blogIJ\b/g, "Read the engine's result by name, never logIJ's text (#277).");

  it("the scan sees the code (sanity)", () => {
    expect(UI.length).toBeGreaterThan(150);
    expect(code("lib/tracking/engine/index.ts")).toMatch(/ENG/);
    expect(engineOut("lib/tracking/engine/inputs/tables.ts")).toBe(0);
    expect(leaves("lib/tracking/engine", "lib/tracking/engine/inputs/t.ts", "../values")).toBe(false);
    expect(leaves("lib/tracking/engine", "lib/tracking/engine/inputs/t.ts", "../../x")).toBe(true);
    expect(engineOut("lib/tracking/engine/logRecords.ts")).toBe(0); // its one import from outside is lib/domain/rules/
    expect(leaves("lib/domain", "lib/domain/t.ts", "@/lib/db")).toBe(true);
    expect(importing(/^@\/lib\/db$/)("app/ai/page.tsx")).toBe(1);
  });
});
