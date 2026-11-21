import { beforeEach, describe, expect, it, vi } from "vitest";

// MATERIAL's History is a right of its own ("material.history"): the list,
// the changes and the earlier sheets open only for someone who sees the tab
// AND holds it — the download route and the screen's actions alike, against
// a stubbed session and database.

const h = vi.hoisted(() => ({
  user: null as null | { id: number; perms: string; hidden: string[] },
  prisma: {
    materialImport: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn() },
    materialRevision: { findMany: vi.fn(), groupBy: vi.fn() },
  },
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
vi.mock("@/lib/server/line", () => ({ getActiveLine: async () => "TR" }));
vi.mock("@/lib/server/auth", () => ({
  getCurrentUser: async () => h.user,
  hasPerm: (u: { perms: string }, p: string) => u.perms.split(",").includes(p),
  hiddenTabsOf: (u: { hidden: string[] } | null) => new Set(u?.hidden ?? []),
  requirePerm: vi.fn(),
}));

import { GET } from "@/app/material/history/[id]/route";
import { materialChangesAction, materialImportsAction } from "@/app/material/actions";

const get = (id: string) => GET(new Request(`http://x/material/history/${id}`), { params: Promise.resolve({ id }) });
const FILE = { fileName: "Nesting.xlsx", type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", line: "TR", sha256: "a", data: new Uint8Array([1, 2]) };

beforeEach(() => {
  vi.clearAllMocks();
  h.user = { id: 1, perms: "material.history", hidden: [] };
  h.prisma.materialImport.findUnique.mockResolvedValue(FILE);
  h.prisma.materialImport.findMany.mockResolvedValue([]);
  h.prisma.materialRevision.findMany.mockResolvedValue([]);
});

describe("the material history's right", () => {
  it("downloads an earlier sheet for someone who holds it", async () => {
    const r = await get("4");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-disposition")).toContain("Nesting.xlsx");
  });

  it("hides the sheet from someone without it, or who does not see the tab", async () => {
    h.user = { id: 2, perms: "consumables.edit", hidden: [] };
    expect((await get("4")).status).toBe(404);
    h.user = { id: 2, perms: "material.history", hidden: ["material"] };
    expect((await get("4")).status).toBe(404);
    h.user = null;
    expect((await get("4")).status).toBe(404);
    expect(h.prisma.materialImport.findUnique).not.toHaveBeenCalled();
  });

  it("closes the screen's list and changes to someone without it", async () => {
    h.user = { id: 2, perms: "consumables.edit", hidden: [] };
    expect(await materialImportsAction()).toMatchObject({ ok: false });
    expect(await materialChangesAction({ q: "MO" })).toMatchObject({ ok: false });
    expect(h.prisma.materialImport.findMany).not.toHaveBeenCalled();
    expect(h.prisma.materialRevision.findMany).not.toHaveBeenCalled();
    h.user = { id: 1, perms: "material.history", hidden: [] };
    expect(await materialImportsAction()).toEqual({ ok: true, imports: [] });
  });
});
