import { describe, expect, it, vi } from "vitest";

// The chat's tiles follow the person's assistant: a tile shows only when the
// tools it works through are theirs — their keys, the screens opened to
// them, the owner's pause on changes.

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {} }));

import type { User } from "@prisma/client";
import { AI_TOOLS, toolsFor } from "@/lib/server/ai/tools";
import { effectiveUser } from "@/lib/server/auth";
import { AI_QUICK_NEEDS, quickActionsFor, quickIdsFor } from "@/lib/domain/aiQuickActions";

const person = (perms: string, o: Partial<User> = {}) => ({ id: 2, name: "Ali", isAdmin: false, isOwner: false, perms, ...o }) as unknown as User;
const ids = (u: User, hidden: string[] = [], actionsPaused = false) => quickIdsFor(toolsFor(u, { hidden: new Set(hidden), actionsPaused }));

describe("the chat's tiles by the person's rights", () => {
  it("names only tools the assistant has", () => {
    const names = new Set(AI_TOOLS.map((t) => t.name));
    for (const [id, needs] of Object.entries(AI_QUICK_NEEDS)) {
      for (const n of needs ?? []) expect(names.has(n), `${id} → ${n}`).toBe(true);
    }
  });

  it("gives the owner every tile", () => {
    const all = ids(effectiveUser(person("", { isOwner: true })));
    expect(all).toEqual(expect.arrayContaining(["report", "whatif", "dispatch", "release", "scan", "automation", "table", "saved"]));
  });

  it("hides the tiles of a screen hidden from the person", () => {
    const u = person("ai.act.tracker");
    expect(ids(u)).toContain("whatif");
    expect(ids(u, ["simulate"])).not.toContain("whatif");
    expect(ids(u, ["dashboard"])).not.toContain("dispatch");
  });

  it("keeps the automation for its key and the scan for a change the person may make", () => {
    expect(ids(person(""))).not.toContain("automation");
    expect(ids(person("ai.automations"))).toContain("automation");
    // tasks need no key, so "any change" is not enough: the scan needs a record it can make
    expect(ids(person(""))).not.toContain("scan");
    expect(ids(person("ai.act.tracker,dept.welding"))).toContain("scan");
    expect(ids(person("ai.act.tracker,dept.welding"), [], true)).not.toContain("scan");
    expect(ids(person(""))).not.toContain("table");
    expect(ids(person("ai.act.stores"))).toContain("table");
  });

  it("always offers what answers from the data", () => {
    expect(ids(person(""))).toEqual(expect.arrayContaining(["report", "chart", "briefing", "problems", "learn"]));
  });

  it("filters the tiles shown", () => {
    const tiles = quickActionsFor({ automations: true, allowed: ["report", "chart"] }).map((a) => a.id);
    expect(tiles).toEqual(["report", "chart"]);
    expect(quickActionsFor({ automations: true }).length).toBeGreaterThan(10);
    expect(quickActionsFor({ automations: true, allowed: ["excel"] }).map((a) => a.id)).toEqual(["excel"]);
  });
});
