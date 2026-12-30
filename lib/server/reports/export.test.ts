import type { User } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

// #1450 (Beda 30-12): the Excel button pressed on a day with no papers yet. The file is the last recorded day's, opens its
// Day cell on that day, and is named by it.

const DAYS = ["2026-12-29", "2026-12-28", "2026-12-27"];
const h = vi.hoisted(() => ({ book: vi.fn<(b: unknown) => Promise<Uint8Array>>(), view: vi.fn<(...a: unknown[]) => Promise<unknown[]>>(), days: [] as string[], args: {} as Record<string, unknown> }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/server/audited", () => ({ audited: vi.fn() }));
vi.mock("@/lib/server/componentFlow", () => ({ FLOW_DAYS: 30 }));
vi.mock("@/lib/server/facts", () => ({ factDaysExact: vi.fn() }));
vi.mock("./bookThread", () => ({ bookOf: h.book }));
vi.mock("./formBook", () => ({ formBook: vi.fn() }));
vi.mock("./excel", () => ({ pickKey: (d: string, s: string) => `${d}|${s}`, SHIFTS: ["full", "day", "night"] }));
vi.mock("./store", () => ({ getReport: async () => ({ slug: "production", title: "Production", errors: [], spec: {
  title: "Production", filters: [{ kind: "period", default: "newest" }, { kind: "shift" }], excelNav: { shift: true },
  pages: [{ id: "a", title: "A", sections: [{ blocks: [{ kind: "table", query: { source: "departments" }, columns: [{ field: "dept" }] }] }] }],
} }) }));
vi.mock("./view", () => ({ argsFor: (_q: unknown, a: { from: string; to: string }) => ({ from: a.from, to: a.to }), ctxOf: () => ({}), pageView: h.view,
  reportArgs: async (_s: unknown, sp: { from: string; to: string }) => ({ day: h.days.find((d) => d <= sp.to) ?? h.days[0], from: sp.from, to: sp.to, shift: "full", month: null, line: null, days: h.days, months: [], missingDay: null, picks: [], importedAt: null }) }));

const { exportReport } = await import("./export");
type Made = { scope: string; period: { from: string; to: string }; pages: { picks?: { days: string[] | null; own: { day: string; shift: string }; views: Record<string, unknown> } }[] };
const file = async (from: string, to: string) => {
  const r = await exportReport({ id: 1, name: "B" } as User, "production", { from, to }, "https://atc.test");
  return { r, made: h.book.mock.calls[0][0] as Made };
};

beforeEach(() => { vi.clearAllMocks(); h.days = DAYS; h.book.mockResolvedValue(new Uint8Array([80, 75])); h.view.mockResolvedValue([{ failed: [], views: [] }]); });

describe("#1450 a report's Excel file of one day", () => {
  it("a day with no papers yet gives the last recorded day's file, open on that day", async () => {
    const { r, made } = await file("2026-12-30", "2026-12-30");
    expect(r).toMatchObject({ ok: true, name: "Production_2026-12-29.xlsx" });
    const picks = made.pages[0].picks!;
    expect(picks.own).toEqual({ day: "2026-12-29", shift: "full" });
    expect(picks.days).toEqual([...DAYS].reverse());
    // every pick the file opens on or offers is there to be read
    expect(Object.keys(picks.views)).toContain(`${picks.own.day}|${picks.own.shift}`);
    expect(made.period).toEqual({ from: "2026-12-29", to: "2026-12-29" });
    expect(made.scope).toContain("29");
    // what the file opens on was read for that day, not for the empty one
    expect(h.view.mock.calls[0][1]).toMatchObject({ day: "2026-12-29", from: "2026-12-29", to: "2026-12-29" });
  });
  it("is the same file as the recorded day's own", async () => {
    await file("2026-12-30", "2026-12-30");
    await file("2026-12-29", "2026-12-29");
    const [a, b] = h.book.mock.calls.map((c) => ({ ...(c[0] as Made), madeAt: null }));
    expect(a).toEqual(b);
  });
  it("a gap between recorded days gives the day before it", async () => {
    h.days = ["2026-12-30", "2026-12-28", "2026-12-27"];
    expect((await file("2026-12-29", "2026-12-29")).made.pages[0].picks!.own.day).toBe("2026-12-28");
  });
  it("the only recorded day needs no Day cell", async () => {
    h.days = ["2026-12-29"];
    const { r, made } = await file("2026-12-30", "2026-12-30");
    expect(r.ok).toBe(true);
    expect(made.pages[0].picks).toMatchObject({ days: null, own: { day: "" } });
  });
  it("a period of several days keeps the days asked, also when it ends on a day with no papers", async () => {
    const { r, made } = await file("2026-12-28", "2026-12-30");
    expect(r).toMatchObject({ ok: true, name: "Production_2026-12-28_2026-12-30.xlsx" });
    expect(made.pages[0].picks).toMatchObject({ days: ["2026-12-28", "2026-12-29"], own: { day: "" } });
    expect(made.period).toEqual({ from: "2026-12-28", to: "2026-12-30" });
  });
});
