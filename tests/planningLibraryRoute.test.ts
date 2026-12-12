import { describe, it, expect, vi } from "vitest";

// ADR 0043 (#418): the planner reads the planning library from the app, as its files, with its key only.
const h = vi.hoisted(() => ({ ok: true }));
vi.mock("@/lib/server/planningKey", () => ({ planningKeyOk: () => h.ok }));
vi.mock("@/lib/server/planLibrary", () => ({ libraryFiles: async () => ({ "02_Machines/fin_capacity.csv": "band_id\nX\n" }) }));

import { GET } from "@/app/api/planning/library/route";

describe("ADR 0043: GET /api/planning/library", () => {
  it("answers the library's files to the planner's key, never cached", async () => {
    h.ok = true;
    const r = await GET(new Request("http://x/api/planning/library", { headers: { "x-planning-key": "k" } }));
    expect(r.status).toBe(200);
    expect(r.headers.get("Cache-Control")).toBe("no-store");
    expect(await r.json()).toEqual({ files: { "02_Machines/fin_capacity.csv": "band_id\nX\n" } });
  });
  it("refuses anyone else", async () => {
    h.ok = false;
    expect((await GET(new Request("http://x/api/planning/library"))).status).toBe(401);
  });
});
