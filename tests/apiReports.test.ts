import { beforeEach, describe, expect, it, vi } from "vitest";

// A report's Excel file through the API (ADR 0107, ADR 0076): GET /api/v1/reports/<slug>.xlsx gives the account the
// file the report's tab gives, only with report.read.

const h = vi.hoisted(() => ({ can: vi.fn(() => true), report: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/access", () => ({ userCan: h.can, forbiddenText: (a: string) => `No right: ${a}`, requireCan: vi.fn(), deniedResponse: vi.fn() }));
vi.mock("@/lib/server/reports/export", () => ({
  exportReport: h.report, baseOf: () => "https://atc.test",
  fileResponse: (f: { name: string; bytes: Uint8Array }) => new Response(f.bytes as Uint8Array<ArrayBuffer>, { headers: { "content-disposition": `attachment; filename="${f.name}"` } }),
}));
vi.mock("@/lib/server/apiTokens", () => ({
  apiCall: async (_r: Request, fn: (u: unknown) => Promise<Response>) => fn({ id: 7, name: "Hermes" }),
  apiRefusal: (status: number, code: string, error: string) => Response.json({ error, code }, { status }),
}));

const { GET } = await import("@/app/api/v1/reports/[file]/route");
const get = (file: string, query = "") => GET(new Request(`https://atc.test/api/v1/reports/${file}${query}`), { params: Promise.resolve({ file }) });
const bytes = new Uint8Array([80, 75, 3, 4]);

beforeEach(() => {
  vi.clearAllMocks();
  h.can.mockReturnValue(true);
  h.report.mockImplementation(async (_u: unknown, slug: string) => (slug === "production" ? { ok: true, name: "Production_2026-12-12.xlsx", bytes } : { ok: false, status: 404, error: `No report "${slug}".` }));
});

describe("a report's Excel by token", () => {
  it("ADR 0107: gives a report on Reports by its slug, with the filters asked", async () => {
    const r = await get("production.xlsx", "?day=2026-12-12&line=TR");
    expect(r.status).toBe(200);
    expect(h.report).toHaveBeenCalledWith({ id: 7, name: "Hermes" }, "production", { day: "2026-12-12", line: "TR" }, "https://atc.test");
    expect(r.headers.get("content-disposition")).toContain("Production_2026-12-12.xlsx");
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(bytes);
  });
  it("is refused without report.read, and builds nothing", async () => {
    h.can.mockReturnValue(false);
    expect((await get("production.xlsx")).status).toBe(403);
    expect(h.report).not.toHaveBeenCalled();
  });
  it("ADR 0113, #806: the old production report file is gone: `daily` and `management` are only a report's word now (404 while none is stored)", async () => {
    expect((await get("daily.xlsx", "?day=2026-12-12")).status).toBe(404);
    expect((await get("management.xlsx")).status).toBe(404);
    expect((await get("secrets.xlsx")).status).toBe(404);
  });
});
