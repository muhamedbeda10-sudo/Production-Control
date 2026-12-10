import { beforeEach, describe, expect, it, vi } from "vitest";

// Change history's Restore (app/admin/history/actions.ts): a refusal for who may put the row back (not an admin, or
// without the line's Closing key) is coded `forbidden`; a row that cannot come back is `invalid` (ADR 0035, #288).

const h = vi.hoisted(() => ({ restore: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/server/auth", () => ({ getCurrentUser: async () => ({ id: 2, name: "Sara" }) }));
vi.mock("@/lib/server/auditRestore", () => ({ restoreDeleted: h.restore }));

import { restoreFromHistory } from "@/app/admin/history/actions";

beforeEach(() => vi.clearAllMocks());

describe("restoreFromHistory", () => {
  it("answers what came back", async () => {
    h.restore.mockResolvedValue({ ok: true, what: "Closing row put back." });
    expect(await restoreFromHistory({ auditId: 9 })).toEqual({ ok: true, data: "Closing row put back." });
    expect(h.restore).toHaveBeenCalledWith(9);
  });

  it("codes a refusal of who may restore as forbidden, and one of the row as invalid", async () => {
    h.restore.mockResolvedValue({ ok: false, error: "You do not have permission for this action — ask the admin.", forbidden: true });
    expect(await restoreFromHistory({ auditId: 9 })).toEqual({ ok: false, code: "forbidden", error: "You do not have permission for this action — ask the admin." });
    h.restore.mockResolvedValue({ ok: false, error: "This row cannot be put back from the history." });
    expect(await restoreFromHistory({ auditId: 9 })).toEqual({ ok: false, code: "invalid", error: "This row cannot be put back from the history." });
  });
});
