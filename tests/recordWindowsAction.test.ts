import { describe, it, expect, vi, beforeEach } from "vitest";

// ---- Settings → Recording windows: the action that keeps them -----------------
// An admin's alone; the set is judged whole (lib/domain/recordingSlot.ts) and
// kept in clock order, or cleared back to the plant's starting two.

const h = vi.hoisted(() => ({
  prisma: { settings: { upsert: vi.fn() } },
  requireAdmin: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("next/cache", () => ({ revalidatePath: h.revalidatePath }));
vi.mock("@/lib/server/auth", () => ({ requireAdmin: h.requireAdmin }));

import { Prisma } from "@prisma/client";
import { saveRecordWindows } from "@/app/admin/settings/actions";

const form = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
};
const windows = (list: unknown) => form({ windows: JSON.stringify(list) });
const saved = () => h.prisma.settings.upsert.mock.calls[0][0].update.recordWindows;

beforeEach(() => {
  vi.clearAllMocks();
  h.requireAdmin.mockResolvedValue({ user: { name: "Admin" } });
  h.prisma.settings.upsert.mockResolvedValue({});
});

describe("saveRecordWindows", () => {
  it("is an admin's alone", async () => {
    h.requireAdmin.mockResolvedValue({ error: "Admins only." });
    expect(await saveRecordWindows(windows([{ from: "00:00", to: "24:00", shift: "S9", day: "today" }]))).toEqual({ ok: false, error: "Admins only." });
    expect(h.prisma.settings.upsert).not.toHaveBeenCalled();
  });

  it("keeps a valid set in clock order, with nothing but its own four fields", async () => {
    expect(await saveRecordWindows(windows([
      { from: "19:00", to: "24:00", shift: "S11", day: "today", note: "x" }, { from: "00:00", to: "07:00", shift: "S11", day: "before" }, { from: "07:00", to: "19:00", shift: "S9", day: "today" },
    ]))).toEqual({ ok: true });
    expect(saved()).toEqual([
      { from: "00:00", to: "07:00", shift: "S11", day: "before" }, { from: "07:00", to: "19:00", shift: "S9", day: "today" }, { from: "19:00", to: "24:00", shift: "S11", day: "today" },
    ]);
    // the pages that record are redrawn: their chip says where a figure lands
    expect(h.revalidatePath.mock.calls.map((c) => c[0])).toEqual(expect.arrayContaining(["/admin/settings", "/tracker", "/worklist/welding"]));
  });

  it("refuses what is not a set of windows, and saves nothing", async () => {
    expect(await saveRecordWindows(form({ windows: "{not json" }))).toMatchObject({ ok: false, error: expect.stringContaining("could not be read") });
    expect(await saveRecordWindows(windows({ from: "00:00" }))).toMatchObject({ ok: false, error: expect.stringContaining("could not be read") });
    expect(await saveRecordWindows(windows([{ from: "00:00", to: "10:00", shift: "S10", day: "before" }]))).toMatchObject({ ok: false, error: expect.stringContaining("Each window needs") });
    expect(await saveRecordWindows(windows([{ from: "00:00", to: "10:00", shift: "S11", day: "yesterday" }]))).toMatchObject({ ok: false, error: expect.stringContaining("Each window needs") });
    expect(await saveRecordWindows(windows([]))).toMatchObject({ ok: false, error: expect.stringContaining("at least one") });
    expect(await saveRecordWindows(windows([{ from: "00:00", to: "10:00", shift: "S11", day: "before" }, { from: "09:00", to: "24:00", shift: "S9", day: "today" }]))).toMatchObject({ ok: false, error: expect.stringContaining("overlap") });
    expect(await saveRecordWindows(windows([{ from: "19:00", to: "04:00", shift: "S11", day: "today" }]))).toMatchObject({ ok: false, error: expect.stringContaining("inside one day") });
    expect(h.prisma.settings.upsert).not.toHaveBeenCalled();
  });

  it("clears them back to the starting two on a reset", async () => {
    expect(await saveRecordWindows(form({ reset: "1" }))).toEqual({ ok: true });
    expect(saved()).toBe(Prisma.DbNull);
  });
});
