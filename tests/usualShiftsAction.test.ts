import { beforeEach, describe, expect, it, vi } from "vitest";

// Tools → Production Workers → Usual shifts (app/admin/workers/actions.ts
// setUsualShifts): the crews' usual shift saved in one go — only by someone
// who keeps the workers list, only the ones that really change, and nothing
// at all when a row cannot be read.

const h = vi.hoisted(() => ({
  tx: { worker: { count: vi.fn(), updateMany: vi.fn() } },
  requirePerm: vi.fn(),
  me: vi.fn(),
  revalidatePath: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: h.revalidatePath }));
vi.mock("@/lib/db", () => ({ prisma: { $transaction: (fn: (tx: typeof h.tx) => unknown) => fn(h.tx) } }));
vi.mock("@/lib/server/auth", () => ({ getCurrentUser: h.me, requirePerm: h.requirePerm, hasPerm: (u: { perms?: string[] }, k: string) => !!u.perms?.includes(k), hiddenTabsOf: () => new Set() }));
vi.mock("@/lib/server/workers", () => ({ serializeWorkerDepts: (d: string[]) => d.join(",") }));

import { setUsualShifts } from "@/app/admin/workers/actions";
import { forbiddenText } from "@/lib/server/access";

const changes = (rows: unknown) => { const fd = new FormData(); fd.set("changes", typeof rows === "string" ? rows : JSON.stringify(rows)); return fd; };

beforeEach(() => {
  vi.clearAllMocks();
  h.me.mockResolvedValue({ id: 2, name: "Sara", perms: ["workers.manage"] });
  h.requirePerm.mockResolvedValue({ user: { name: "Sara" } });
  h.tx.worker.updateMany.mockResolvedValue({ count: 0 });
});

describe("setUsualShifts", () => {
  it("needs the Workers permission, and writes nothing without it", async () => {
    h.me.mockResolvedValue({ id: 2, name: "Sara", perms: [] });
    expect(await setUsualShifts(changes([{ id: 1, shift: "S11" }]))).toEqual({ ok: false, code: "forbidden", error: forbiddenText("workers.manage") });
    expect(h.tx.worker.count).not.toHaveBeenCalled();
    expect(h.tx.worker.updateMany).not.toHaveBeenCalled();
  });

  it("moves each crew in one write, touching only the ones not on that shift already", async () => {
    h.tx.worker.count.mockResolvedValue(3);
    expect(await setUsualShifts(changes([{ id: 1, shift: "S11" }, { id: 2, shift: "S11" }, { id: 3, shift: "S9" }]))).toEqual({ ok: true, data: undefined });
    expect(h.tx.worker.updateMany.mock.calls.map(([a]) => a)).toEqual([
      { where: { id: { in: [3] }, usualShift: { not: "S9" } }, data: { usualShift: "S9" } },
      { where: { id: { in: [1, 2] }, usualShift: { not: "S11" } }, data: { usualShift: "S11" } },
    ]);
    expect(h.revalidatePath).toHaveBeenCalledWith("/shifts");
  });

  it("refuses a shift it does not know, an unreadable list and an empty one before touching anything", async () => {
    expect(await setUsualShifts(changes([{ id: 1, shift: "S11" }, { id: 2, shift: "night" }]))).toMatchObject({ ok: false, code: "invalid", error: "Pick the usual shift: Day or Night." });
    expect(await setUsualShifts(changes([{ id: "x", shift: "S9" }]))).toMatchObject({ ok: false, code: "invalid", error: "Pick the usual shift: Day or Night." });
    expect(await setUsualShifts(changes("{not json"))).toMatchObject({ ok: false, code: "invalid", error: "The list could not be read — reload the page and try again." });
    expect(await setUsualShifts(changes([]))).toMatchObject({ ok: false, code: "invalid", error: "Nothing was changed." });
    expect(h.tx.worker.count).not.toHaveBeenCalled();
  });

  it("saves nobody when one of them is gone from the list", async () => {
    h.tx.worker.count.mockResolvedValue(1);
    expect(await setUsualShifts(changes([{ id: 1, shift: "S11" }, { id: 99, shift: "S11" }]))).toEqual({ ok: false, code: "stale", error: "A worker on the list is no longer there — reload the page." });
    expect(h.tx.worker.updateMany).not.toHaveBeenCalled();
    expect(h.revalidatePath).not.toHaveBeenCalled();
  });
});
