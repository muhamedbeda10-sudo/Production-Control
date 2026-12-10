import { beforeEach, describe, expect, it, vi } from "vitest";

// The 🧱's material follows the screens (audit SEC-11, SCR-5; lib/domain/tabs.ts seesMaterial): read and written by
// whom sees the Material tab or the 🧱 on the transformers' Plan Tracker, whatever keys they hold.

const h = vi.hoisted(() => ({ hidden: new Set<string>(), set: vi.fn(), voidEntry: vi.fn(), known: vi.fn() }));
const user = { id: 7, name: "Mona" };

vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/auth", () => ({
  getCurrentUser: async () => user,
  requirePerm: async () => ({ user }),
  hasPerm: () => true,
  hiddenTabsOf: () => h.hidden,
}));
vi.mock("@/lib/server/errors", () => ({ userMessage: (e: Error) => e.message }));
vi.mock("@/lib/server/moMaterial", () => ({ getMoMaterial: vi.fn(), knownMaterialList: h.known, setMoMaterial: h.set, voidMoMaterialEntry: h.voidEntry }));

import { materialCodesAction, removeMoMaterialEntryAction, setMoMaterialAction } from "@/app/tracker/materialActions";
import { seesMaterial } from "@/lib/domain/tabs";

beforeEach(() => {
  vi.clearAllMocks();
  h.known.mockResolvedValue([]);
  h.set.mockResolvedValue({ mos: ["MO-1"], before: [] });
});

describe("seesMaterial", () => {
  it("is the Material tab, or the 🧱 on a Plan Tracker the person sees", () => {
    expect(seesMaterial(new Set())).toBe(true);
    expect(seesMaterial(new Set(["tracker", "tracker.lv"]))).toBe(true);           // the Material tab alone
    expect(seesMaterial(new Set(["material"]))).toBe(true);                         // the 🧱 alone
    expect(seesMaterial(new Set(["material", "tracker.material"]))).toBe(false);
    expect(seesMaterial(new Set(["material", "tracker"]))).toBe(false);             // the 🧱 is on the hidden tracker
  });
});

describe("the 🧱's actions", () => {
  const form = { mos: ["MO-1"], item: "TN", lines: [{ code: "C-1", value: 0.3 }] };
  it("read and write for whom sees the material", async () => {
    h.hidden = new Set(["tracker"]);
    expect(await materialCodesAction()).toMatchObject({ ok: true });
    expect(await setMoMaterialAction(form)).toMatchObject({ ok: true });
    expect(await removeMoMaterialEntryAction(3)).toEqual({ ok: true });
  });
  it("refuse whom sees neither, the keys notwithstanding", async () => {
    h.hidden = new Set(["material", "tracker.material"]);
    for (const r of [await materialCodesAction(), await setMoMaterialAction(form), await removeMoMaterialEntryAction(3)]) expect(r).toMatchObject({ ok: false, error: expect.stringContaining("not opened") });
    expect(h.set).not.toHaveBeenCalled();
    expect(h.voidEntry).not.toHaveBeenCalled();
  });
});
