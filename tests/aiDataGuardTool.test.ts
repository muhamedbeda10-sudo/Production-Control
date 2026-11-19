import { beforeEach, describe, expect, it, vi } from "vitest";

// get_data_guard (lib/server/ai/tools/guard.ts): today's findings as the
// nightly guard sees them, the hidden screens' left out.

const h = vi.hoisted(() => ({ findings: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/dataGuard", () => ({ dataGuardFindings: h.findings }));

import { getDataGuardTool } from "@/lib/server/ai/tools/guard";
import type { ToolCtx } from "@/lib/server/ai/tools/types";

const ctx = (hidden: string[] = []) => ({ user: { id: 1 }, hidden: new Set(hidden), now: new Date("2026-11-03T10:00:00Z"), todayISO: "2026-11-03", conversationId: null, automationId: null }) as unknown as ToolCtx;

beforeEach(() => {
  vi.clearAllMocks();
  h.findings.mockResolvedValue([
    { kind: "openStop", text: "L2 (Cut) has a stop open since 2026-11-01 (2 days)", ref: { stopId: 1 } },
    { kind: "closeoutReady", text: "Close-out row #3 ready to close for 4 days", ref: { closeoutId: 3 } },
    { kind: "oldReturn", text: "A return of B1 TN ×1 to Welding is still open after 9 days", ref: { returnId: 9 } },
  ]);
});

describe("get_data_guard", () => {
  it("reads today's findings with the report the guard writes", async () => {
    const r = await getDataGuardTool.run({}, ctx());
    expect(r.ok).toBe(true);
    expect(h.findings).toHaveBeenCalledWith("2026-11-03", new Set());
    const out = JSON.parse(r.text);
    expect(out).toMatchObject({ today: "2026-11-03", count: 3 });
    expect(out.kinds.openStop).toBe("Machine stops still open from an earlier day");
    expect(out.findings.map((f: { kind: string }) => f.kind)).toEqual(["openStop", "closeoutReady", "oldReturn"]);
  });

  it("asks for the findings the person may see — the hidden screens' left out", async () => {
    await getDataGuardTool.run({}, ctx(["shifts", "closeout"]));
    expect(h.findings).toHaveBeenCalledWith("2026-11-03", new Set(["shifts", "closeout"]));
  });

  it("says so when nothing looks wrong", async () => {
    h.findings.mockResolvedValue([]);
    const out = JSON.parse((await getDataGuardTool.run({}, ctx())).text);
    expect(out).toMatchObject({ count: 0, findings: [] });
  });
});
