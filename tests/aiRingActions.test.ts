import { beforeEach, describe, expect, it, vi } from "vitest";

// The AI ring's two saves: a person's own ring needs the ring's key and only
// takes tiles their assistant can do; the plant's ring is an admin's.

const h = vi.hoisted(() => ({
  me: null as unknown, has: vi.fn(), admin: vi.fn(), quick: vi.fn(),
  prefUpsert: vi.fn(), prefDelete: vi.fn(), settingsUpsert: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: { userPref: { upsert: h.prefUpsert, deleteMany: h.prefDelete }, settings: { upsert: h.settingsUpsert } } }));
vi.mock("@/lib/server/auth", () => ({ getCurrentUser: async () => h.me, hasPerm: h.has, requireAdmin: h.admin }));
vi.mock("@/lib/server/aiRing", () => ({ aiRingChoicesOf: h.quick }));

import { saveMyAiRing, saveUserPref } from "@/app/prefs/actions";
import { saveAiRingDefault } from "@/app/admin/settings/actions";

const fd = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

beforeEach(() => {
  vi.clearAllMocks();
  h.me = { id: 7, name: "Sara" };
  h.has.mockReturnValue(true);
  h.quick.mockResolvedValue(["report", "chart", "briefing"]);
  h.admin.mockResolvedValue({ user: { name: "Beda" } });
});

describe("a person's own AI ring", () => {
  it("needs a sign-in and the ring's key", async () => {
    h.me = null;
    expect((await saveMyAiRing(["report"])).ok).toBe(false);
    h.me = { id: 7 };
    h.has.mockReturnValue(false);
    expect(await saveMyAiRing(["report"])).toEqual({ ok: false, error: expect.stringContaining("not open to you") });
    expect(h.prefUpsert).not.toHaveBeenCalled();
  });
  it("keeps only tiles their assistant can do, in order", async () => {
    expect(await saveMyAiRing(["nope"])).toMatchObject({ ok: false });
    expect(await saveMyAiRing(["chart", "report", "chart"])).toEqual({ ok: true });
    expect(h.prefUpsert).toHaveBeenCalledWith(expect.objectContaining({ where: { userId_key: { userId: 7, key: "ai:ring" } }, create: expect.objectContaining({ value: "chart,report" }) }));
  });
  it("keeps a page only when their menus list it", async () => {
    h.quick.mockResolvedValue(["report", "page:tracker"]);
    expect(await saveMyAiRing(["page:settings"])).toEqual({ ok: false, error: expect.stringContaining("Settings") });
    expect(await saveMyAiRing(["page:tracker", "report"])).toEqual({ ok: true });
    expect(h.prefUpsert).toHaveBeenCalledWith(expect.objectContaining({ create: expect.objectContaining({ value: "page:tracker,report" }) }));
  });
  it("is never written past its own save", async () => {
    h.has.mockReturnValue(false);
    expect(await saveUserPref("ai:ring", "nope")).toMatchObject({ ok: false });
    expect(h.prefUpsert).not.toHaveBeenCalled();
  });
  it("goes back to the plant's ring", async () => {
    expect(await saveMyAiRing(null)).toEqual({ ok: true });
    expect(h.prefDelete).toHaveBeenCalledWith({ where: { userId: 7, key: "ai:ring" } });
  });
});

describe("the plant's AI ring", () => {
  it("is an admin's", async () => {
    h.admin.mockResolvedValue({ error: "No permission." });
    expect(await saveAiRingDefault(fd({ tiles: "report" }))).toEqual({ ok: false, error: "No permission." });
    expect(h.settingsUpsert).not.toHaveBeenCalled();
  });
  it("keeps any of the tiles, checked, or resets to the default", async () => {
    expect(await saveAiRingDefault(fd({ tiles: "nope" }))).toMatchObject({ ok: false });
    expect(await saveAiRingDefault(fd({ tiles: "nope,report" }))).toMatchObject({ ok: false });
    expect(await saveAiRingDefault(fd({ tiles: "whatif,report" }))).toEqual({ ok: true });
    expect(h.settingsUpsert).toHaveBeenLastCalledWith(expect.objectContaining({ update: { aiRing: "whatif,report" } }));
    await saveAiRingDefault(fd({ reset: "true" }));
    expect(h.settingsUpsert).toHaveBeenLastCalledWith(expect.objectContaining({ update: { aiRing: null } }));
  });
});
