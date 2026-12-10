import { describe, it, expect, vi, beforeEach } from "vitest";
import { LV_ITEMS } from "@/lib/domain/meterBox";

// ---- how the daily screens read the ledger ------------------------------------
// The ledger (HandoverEntry) is the largest table a request touches, and two
// loaders used to read far more of it than they looked at: the per-line daily
// log pulled every column of every row. These tests pin the shape of that read.

const h = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    prisma: {
      plan: { findMany: fn() },
      planSchedule: { findMany: fn(), groupBy: vi.fn(async () => []) },
      masterOrder: { findMany: fn() },
      handoverEntry: { findMany: fn(), groupBy: fn() },
    },
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: h.prisma }));
// outside a request there is no cookie jar — the real helper falls back to
// transformers, but `next/headers` cannot be imported under vitest at all
vi.mock("next/headers", () => ({ cookies: async () => { throw new Error("outside a request"); } }));

import { loadAllHandover, loadAllHandoverOf } from "@/lib/server/loads";
import { utcDate } from "@/lib/domain/dates";

const D1 = utcDate(2026, 8, 10);
const QUEUE_FIELDS = { planNo: true, dept: true, bom: true, mo: true, item: true, qty: true, date: true };

beforeEach(() => {
  vi.clearAllMocks();
  h.prisma.plan.findMany.mockResolvedValue([{ planNo: 34, startDate: new Date("2026-08-08T00:00:00.000Z") }]);
  h.prisma.masterOrder.findMany.mockResolvedValue([]);
  h.prisma.planSchedule.findMany.mockResolvedValue([]);
  h.prisma.handoverEntry.findMany.mockResolvedValue([]);
  h.prisma.handoverEntry.groupBy.mockResolvedValue([]);
});

describe("loadAllHandoverOf — the per-line daily log", () => {
  it("selects only the fields the queue maths read, and keeps the line filter", async () => {
    await loadAllHandoverOf("LV");
    expect(h.prisma.handoverEntry.findMany).toHaveBeenCalledTimes(1);
    expect(h.prisma.handoverEntry.findMany.mock.calls[0][0]).toEqual({ where: { item: { in: [...LV_ITEMS] } }, select: QUEUE_FIELDS });
  });

  it("reads transformers as every row that is not a panel", async () => {
    await loadAllHandoverOf("TR");
    expect(h.prisma.handoverEntry.findMany.mock.calls[0][0]).toEqual({ where: { item: { notIn: [...LV_ITEMS] } }, select: QUEUE_FIELDS });
  });

  it("hands the rows through untouched for the line on screen", async () => {
    const row = { planNo: 34, dept: "Cut", bom: "B-1", mo: "MO-1", item: "TC", qty: 3, date: D1 };
    h.prisma.handoverEntry.findMany.mockResolvedValue([row]);
    expect(await loadAllHandover()).toEqual([row]);
    expect(h.prisma.handoverEntry.findMany.mock.calls[0][0].select).toEqual(QUEUE_FIELDS);
  });
});
