import { beforeEach, describe, expect, it, vi } from "vitest";

// The report's Excel files through the API (#604, ADR 0076): GET /api/v1/reports/<kind>.xlsx gives the account the
// same file the screens' downloads give, built by the same builder, only with report.read.

const h = vi.hoisted(() => ({ can: vi.fn(() => true), daily: vi.fn(), management: vi.fn(), report: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/server/access", () => ({ userCan: h.can, forbiddenText: (a: string) => `No right: ${a}`, requireCan: vi.fn(), deniedResponse: vi.fn() }));
vi.mock("@/lib/server/tracking", () => ({ reportWorkbook: h.daily, extraWorkOf: vi.fn(async () => []) }));
vi.mock("@/lib/server/managementReport", () => ({ managementWorkbook: h.management }));
vi.mock("@/lib/server/reports/export", () => ({ exportReport: h.report, baseOf: () => "https://atc.test" }));
vi.mock("@/lib/server/timing", () => ({ timed: (_l: string, fn: () => unknown) => fn(), withServerTiming: (fn: unknown) => fn }));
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
  h.daily.mockResolvedValue({ name: "ATC Daily Production Report 2026-12-12.xlsx", bytes, day: "2026-12-12", dataAt: 1, checkFailed: false, days: { in: 1, of: 1 }, dayGaps: [] });
  h.management.mockResolvedValue({ name: "Management report 2026-12-12.xlsx", bytes });
  h.report.mockImplementation(async (_u: unknown, slug: string) => (slug === "dashboard" ? { ok: true, name: "Dashboard_2026-12-12.xlsx", bytes } : { ok: false, status: 404, error: `No report "${slug}".` }));
});

describe("#604: the report's Excel by token", () => {
  it("gives the daily report's file for the day asked, as the screen's builder makes it", async () => {
    const r = await get("daily.xlsx", "?day=2026-12-12");
    expect(r.status).toBe(200);
    expect(h.daily).toHaveBeenCalledWith("2026-12-12", "month"); // the API gives the whole month (#785: the day alone is the Reports page's choice)
    expect(r.headers.get("content-disposition")).toContain("ATC Daily Production Report 2026-12-12.xlsx");
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(bytes);
  });
  it("gives the Management report's file, the newest day when none is asked", async () => {
    expect((await get("management.xlsx")).status).toBe(200);
    expect(h.management).toHaveBeenCalledWith(null);
  });
  it("is refused without report.read, and builds nothing", async () => {
    h.can.mockReturnValue(false);
    expect((await get("daily.xlsx")).status).toBe(403);
    expect(h.daily).not.toHaveBeenCalled();
  });
  it("ADR 0107: gives a report on Reports by its slug, with the filters asked", async () => {
    const r = await get("dashboard.xlsx", "?day=2026-12-12&line=TR");
    expect(r.status).toBe(200);
    expect(h.report).toHaveBeenCalledWith({ id: 7, name: "Hermes" }, "dashboard", { day: "2026-12-12", line: "TR" }, "https://atc.test");
    h.can.mockReturnValue(false);
    expect((await get("dashboard.xlsx")).status).toBe(403);
    expect(h.report).toHaveBeenCalledTimes(1);
  });
  it("refuses an unknown report and a malformed day", async () => {
    expect((await get("secrets.xlsx")).status).toBe(404);
    expect((await get("daily.xlsx", "?day=12-12-2026")).status).toBe(400);
    expect(h.daily).not.toHaveBeenCalled();
  });
  it("says so when there is no production data yet", async () => {
    h.daily.mockResolvedValue(null);
    expect((await get("daily.xlsx")).status).toBe(404);
  });
});
