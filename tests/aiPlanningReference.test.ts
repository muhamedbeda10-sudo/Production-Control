import { describe, expect, it, vi } from "vitest";
import type { User } from "@prisma/client";

// get_tracker_summary (an API read) on 18 reference cases of synthetic data: TR/LV defaults, months and carryover,
// search, holds, completion, urgency, LV product/family filters, OSP, excluded components and empty results. The
// expected totals are fixed reference values, not worked out by the code under test (was evals/planning, #593).

vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/line", () => ({ withLine: (_line: string, run: () => unknown) => run() }));

import { trackerSummaryTool } from "@/lib/server/ai/tools/planning";
import type { ToolCtx } from "@/lib/server/ai/tools/types";
import { OUTSOURCED, PANELS, PLANNING_CASES, TRANSFORMERS, type PlanningCase } from "@/tests/fixtures/planning";

const fixtureTool = (test: PlanningCase) => trackerSummaryTool({ tr: async () => (test.outsourced ? OUTSOURCED : TRANSFORMERS), lv: async () => PANELS });
const context = (test: PlanningCase): ToolCtx => ({
  user: { id: 1, name: "Reference planner" } as User, hidden: new Set(), now: new Date("2026-10-24T08:00:00Z"),
  todayISO: "2026-10-24", line: test.line, page: { path: "/tracker", filters: { ...test.filters } },
});

describe("the Plan Tracker's summary on the reference cases", () => {
  it.each(PLANNING_CASES)("$id — $question", async (test) => {
    const result = await fixtureTool(test).run({ usePageFilters: true }, context(test));
    expect(result.ok).toBe(true);
    const data = JSON.parse(result.text);
    expect(data.totals).toMatchObject(test.expected);
    for (const card of test.cards ?? []) expect(data.components.find((actual: { it: string }) => actual.it === card.it)).toMatchObject(card);
    expect(result.links?.every((link) => link.href.startsWith("/") && !link.href.startsWith("//"))).toBe(true);
  });
});
