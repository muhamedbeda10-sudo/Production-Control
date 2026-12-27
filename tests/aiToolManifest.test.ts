import { describe, expect, it, vi } from "vitest";

// The assistant's tools are one manifest (lib/server/ai/tools/index.ts): each
// in exactly one part of the app, and every tool its rules and guides name is
// one it has — so a renamed tool cannot leave a rule pointing nowhere.

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {} }));

import { AI_ACTIONS, AI_TOOL_GROUPS, AI_TOOLS } from "@/lib/server/ai/tools";
import { CORE_RULES, GUIDES } from "@/lib/server/ai/guides";
import { AI_DOMAINS, AI_GUIDE_NAMES } from "@/lib/domain/aiGuides";
import type { JsonSchema } from "@/lib/domain/aiInput";
import { LIB_TABLES } from "@/lib/domain/planLibrary";

/** Words in the rules shaped like a tool's name that are not tools. */
const NOT_TOOLS = new Set(["tool_search_tool_bm25", "database_index", "inputs_used"]);

/** The words of the tools' own inputs — their fields and the values they take (a method's name) — which a guide may name too. */
function inputWords(s: JsonSchema, out = new Set<string>()): Set<string> {
  if (s.type === "object") for (const [k, v] of Object.entries(s.properties)) inputWords(v, out.add(k));
  else if (s.type === "array") inputWords(s.items, out);
  else if ("enum" in s) for (const e of s.enum ?? []) out.add(e);
  return out;
}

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
  it("has tools that read, and proposals that only prepare a card — each on a screen, each with what an approval runs", () => {
    for (const t of AI_TOOLS) expect(["read", "propose"], t.name).toContain(t.kind);
    const proposals = AI_TOOLS.filter((t) => t.kind === "propose");
    expect(proposals.map((t) => t.name).sort()).toEqual([
      "propose_account_access", "propose_account_active", "propose_account_create", "propose_account_delete", "propose_account_password", "propose_ask", "propose_ask_end", "propose_assistant_forget", "propose_assistant_keep",
      "propose_card_pieces", "propose_cards_shown", "propose_closing_rows", "propose_delay_note", "propose_form_file",
      "propose_library_change", "propose_log_change", "propose_machine_stop", "propose_macro",
      "propose_no_production", "propose_paper_turn", "propose_parts_map_change", "propose_parts_map_changes", "propose_plan_file", "propose_plan_order", "propose_quality_accept",
      "propose_record_papers", "propose_recording_paper", "propose_report", "propose_report_remove", "propose_shift_hours", "propose_stop_delete", "propose_stop_end", "propose_stop_fix", "propose_table_look", "propose_weekly_plan",
    ]);
    for (const t of proposals) {
      expect(t.name, t.name).toMatch(/^propose_/);
      expect(t.serial, t.name).toBe(true);
      expect(!!(t.tabs?.length || t.access), t.name).toBe(true);
      expect(AI_ACTIONS.get(t.name), t.name).toBeDefined();
      expect(t.description, t.name).toMatch(/approval card/);
    }
    expect([...AI_ACTIONS.keys()].sort()).toEqual(proposals.map((t) => t.name).sort());
  });
  it("ADR 0087: the floor's records have API cards, each on its matrix action (#633)", () => {
    const access = Object.fromEntries(AI_TOOLS.map((t) => [t.name, t.access]));
    expect(access).toMatchObject({
      propose_no_production: "shifts.noProduction", propose_delay_note: "report.delays", propose_machine_stop: "shifts.stops",
      propose_stop_end: "shifts.stops", propose_stop_fix: "shifts.stops", propose_stop_delete: "shifts.stops", propose_closing_rows: "closeout.write", get_machine_stops: "shifts.read",
    });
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
    // and the Planning library's column names, which propose_library_change takes as values (set.column)
    const words = new Set([...AI_TOOLS.flatMap((t) => [...inputWords(t.schema)]), ...LIB_TABLES.flatMap((t) => t.columns.map((c) => c.header))]);
    for (const [where, text] of [["core", CORE_RULES], ...Object.entries(GUIDES)]) {
      for (const n of text.match(/\b[a-z]+(?:_[a-z0-9]+)+\b/g) ?? []) if (!NOT_TOOLS.has(n) && !words.has(n)) expect(names.has(n), `${where} → ${n}`).toBe(true);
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
