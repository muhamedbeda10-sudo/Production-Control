import { describe, expect, it, vi } from "vitest";

// The assistant's tools are one manifest (lib/server/ai/tools/index.ts): each
// in exactly one part of the app, and every tool its rules and guides name is
// one it has — so a renamed tool cannot leave a rule pointing nowhere.

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {} }));

import { AI_TOOL_GROUPS, AI_TOOLS } from "@/lib/server/ai/tools";
import { CORE_RULES, GUIDES } from "@/lib/server/ai/guides";
import { AI_DOMAINS, AI_GUIDE_NAMES } from "@/lib/domain/aiGuides";
import { NEST_METHODS, PLAN_METHODS } from "@/lib/domain/plannerAdvice";

/** Words in the rules shaped like a tool's name that are not tools. */
const NOT_TOOLS = new Set(["tool_search_tool_bm25", "database_index", "inputs_used",
  // the planner's own words: its methods and the fields of its tools' inputs
  ...PLAN_METHODS, ...NEST_METHODS, "plan_method", "nest_method"]);

describe("the tools' manifest", () => {
  it("puts every tool in one part, and every part has tools", () => {
    const names = AI_TOOLS.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    expect(AI_TOOL_GROUPS.map((g) => g.domain).sort()).toEqual([...AI_DOMAINS].sort());
    for (const g of AI_TOOL_GROUPS) {
      expect(g.tools.length, g.domain).toBeGreaterThan(0);
      for (const t of g.tools) expect(t.domain, t.name).toBe(g.domain);
    }
  });
  it("gives every tool a name, a title and an input schema the API takes", () => {
    for (const t of AI_TOOLS) {
      expect(t.name, t.name).toMatch(/^[a-z][a-z0-9_]{2,63}$/);
      expect(t.title.trim(), t.name).not.toBe("");
      expect(t.schema.type, t.name).toBe("object");
      expect(t.schema.additionalProperties, t.name).toBe(false);
    }
  });
  it("has only tools that read — the assistant changes nothing", () => {
    for (const t of AI_TOOLS) expect(t.kind, t.name).toBe("read");
  });
  it("keeps the always-loaded tools few — the core", () => {
    const loaded = AI_TOOLS.filter((t) => t.loaded).map((t) => t.name).sort();
    expect(loaded).toEqual(["describe_tables", "load_guide", "query_database"]);
  });
});

describe("the rules and guides", () => {
  it("have a guide for every part but core", () => {
    expect(Object.keys(GUIDES).sort()).toEqual([...AI_GUIDE_NAMES].sort());
    for (const g of AI_GUIDE_NAMES) expect(GUIDES[g].length, g).toBeGreaterThan(200);
  });
  it("name only tools the assistant has", () => {
    const names = new Set(AI_TOOLS.map((t) => t.name));
    for (const [where, text] of [["core", CORE_RULES], ...Object.entries(GUIDES)]) {
      for (const n of text.match(/\b[a-z]+(?:_[a-z0-9]+)+\b/g) ?? []) if (!NOT_TOOLS.has(n)) expect(names.has(n), `${where} → ${n}`).toBe(true);
    }
  });
  it("say once each, in one place", () => {
    const lines = [CORE_RULES, ...Object.values(GUIDES)].join("\n").split("\n").filter((l) => l.startsWith("- ") && l.length > 80);
    expect(new Set(lines).size).toBe(lines.length);
  });
  it("keep the system prompt to what every question needs", () => {
    expect(CORE_RULES.length).toBeLessThan(40_000);
  });
});
