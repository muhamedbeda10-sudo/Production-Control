import { describe, expect, it, vi } from "vitest";

// The assistant's tools are one manifest (lib/server/ai/tools/index.ts): each
// in exactly one part of the app, and every tool its rules and guides name is
// one it has — so a renamed tool cannot leave a rule pointing nowhere.

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {} }));

import { AI_TOOL_GROUPS, AI_TOOLS } from "@/lib/server/ai/tools";
import { CORE_RULES, GUIDES } from "@/lib/server/ai/guides";
import { AI_DOMAINS, AI_GUIDE_NAMES } from "@/lib/domain/aiGuides";
import { AI_AREA_KEY } from "@/lib/domain/aiActions";

/** Words in the rules shaped like a tool's name that are not tools. */
const NOT_TOOLS = new Set(["tool_search_tool_bm25", "database_index", "inputs_used", "consumables_dashboard", "sheet_row"]);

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
  it("gives every write tool an area the owner's keys know, and a risk", () => {
    for (const t of AI_TOOLS) {
      if (t.kind !== "write") continue;
      expect(t.area in AI_AREA_KEY, `${t.name}: ${t.area}`).toBe(true);
      expect(t.risk, t.name).toBeDefined();
    }
  });
  it("keeps the always-loaded tools few — the core, the machine board and the stores' read", () => {
    const loaded = AI_TOOLS.filter((t) => t.loaded).map((t) => t.name).sort();
    expect(loaded).toEqual(["describe_tables", "get_machine_board", "load_guide", "query_database", "read_ai_store", "remember"]);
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
    const guides = Object.values(GUIDES).join("\n").length;
    expect(CORE_RULES.length).toBeLessThan(40_000);
    expect(guides).toBeGreaterThan(CORE_RULES.length / 2);
  });
});
