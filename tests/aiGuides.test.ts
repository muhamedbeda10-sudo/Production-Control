import { describe, expect, it, vi } from "vitest";

// A part's guide and a table's whole definition, asked for through the API's tools (load_guide, describe_tables).

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {} }));

import type { User } from "@prisma/client";
import { GUIDES } from "@/lib/server/ai/guides";
import { describeTablesTool, loadGuideTool } from "@/lib/server/ai/tools/guides";
import { checkToolInput } from "@/lib/server/ai/tools";
import type { ToolCtx } from "@/lib/server/ai/tools/types";

const ctx: ToolCtx = { user: { id: 1, name: "Sara", isOwner: true, isAdmin: true, perms: "" } as unknown as User, hidden: new Set<string>(), now: new Date(), todayISO: "2026-11-19" };
const count = (s: string, part: string) => s.split(part).length - 1;

describe("load_guide", () => {
  it("reads the guides asked for, tagged so the chat knows they are there", async () => {
    const input = checkToolInput(loadGuideTool, { guides: ["planning", "floor", "planning"] });
    if (!input.ok) throw new Error(input.error);
    const r = await loadGuideTool.run(input.input, ctx);
    expect(r.ok).toBe(true);
    expect(count(r.text, "<guide name=")).toBe(2);
    expect(r.text).toContain(GUIDES.floor.slice(0, 200));
  });
  it("takes only the guides there are", () => {
    expect(checkToolInput(loadGuideTool, { guides: ["core"] }).ok).toBe(false);
    expect(checkToolInput(loadGuideTool, { guides: [] }).ok).toBe(false);
  });
});

describe("describe_tables", () => {
  it("gives each table's whole definition by its name in any case, and says which names are no table", async () => {
    const r = await describeTablesTool.run({ tables: ["closeoutentry", '"MachineDowntime"', "Nope"] }, ctx);
    expect(r.ok).toBe(true);
    expect(r.text).toContain('<table_definition name="CloseoutEntry">');
    expect(r.text).toContain("// One row per Close-out manufacturing order");
    expect(r.text).toContain('<table_definition name="MachineDowntime">');
    expect(r.text).toContain('No table of that name: "Nope"');
  });
  it("never describes a table closed to the person", async () => {
    const r = await describeTablesTool.run({ tables: ["CloseoutEntry"] }, { ...ctx, hidden: new Set(["closeout"]) });
    expect(r.ok).toBe(false);
    expect(r.text).not.toContain("<table_definition");
    expect(r.text).toContain("Not opened for this person");
  });
});
