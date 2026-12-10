import { beforeEach, describe, expect, it, vi } from "vitest";

// The assistant's Plan Tracker and Daily log tools: what each one's card says
// (before → after), which of the app's own actions it runs with what, and how
// it is undone — against a stubbed database and stubbed actions.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  // the undo of a push runs the real restoreWorklistPush (lib/server/rowSnapshots.ts) inside this transaction
  const tx = { worklistPush: { deleteMany: fn(), createMany: fn() } };
  return {
    tx,
    prisma: {
      masterOrder: { findMany: fn(), findUnique: fn() },
      planSchedule: { groupBy: vi.fn(async () => []) },
      handoverEntry: { groupBy: fn(), findUnique: fn(), findMany: fn() },
      worklistPush: { findMany: fn(), count: fn() },
      $transaction: vi.fn(async (f: (t: typeof tx) => Promise<unknown>) => f(tx)),
    },
    perms: new Set<string>(),
    checkOutputChain: fn(),
    getSettings: fn(),
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/server/auth", () => ({
  hasPerm: (_u: unknown, k: string) => h.perms.has(k),
  requirePerm: async (k: string) => (h.perms.has(k) ? { user: { id: 1, name: "Sara" } } : { error: "You do not have permission to do this." }),
}));
vi.mock("@/lib/server/line", () => ({ withLine: (_l: string, f: () => unknown) => f() }));
vi.mock("@/lib/server/masterTracker", () => ({ getMasterTracker: vi.fn() }));
vi.mock("@/lib/server/lvTracker", () => ({ getLvTracker: vi.fn() }));
vi.mock("@/lib/server/data", () => ({ getSettings: h.getSettings }));
vi.mock("@/lib/server/outputGuard", () => ({ checkOutputChain: h.checkOutputChain, recheckChainLocked: async () => {}, ChainRefused: class extends Error {}, lockOrder: async () => {}, lockOrders: async () => {}, orderLockKey: (r: { mo?: string | null; bom: string }) => (r.mo ?? "").trim() || `bom:${r.bom}`, sameTotal: (a: number, b: number) => Math.abs(a - b) < 1e-6 }));
import { AI_TOOLS } from "@/lib/server/ai/tools";

beforeEach(() => {
  vi.clearAllMocks();
  h.perms.clear();
  h.checkOutputChain.mockResolvedValue(null);
  h.getSettings.mockResolvedValue({});
});

describe("the registry", () => {
  it("has unique names, a description, and every required field in its schema", () => {
    const names = AI_TOOLS.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    for (const t of AI_TOOLS) {
      expect(t.description.length, t.name).toBeGreaterThan(40);
      for (const r of t.schema.required ?? []) expect(t.schema.properties, `${t.name}.${r}`).toHaveProperty(r);
    }
  });
});
