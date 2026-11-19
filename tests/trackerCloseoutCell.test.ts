import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MasterTrackerTable } from "@/components/MasterTrackerTable";
import type { MasterTrackerRow } from "@/lib/server/masterTracker";
import { ITEMS } from "@/lib/domain/constants";

const { filters } = vi.hoisted(() => ({
  filters: {} as Record<string, string>,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/tracker" }));
vi.mock("@/app/orders/actions", () => ({
  setOrderHold: vi.fn(), setOrderStatus: vi.fn(),
  decidePlanQty: vi.fn(), setExcludedItems: vi.fn(), setOrderQty: vi.fn(), setOrderSpec: vi.fn(),
  setGroupOrderSpec: vi.fn(), setGroupFins: vi.fn(), setOrderPriority: vi.fn(),
  pushOrderToWorklist: vi.fn(), removeOrderMonth: vi.fn(),
}));
vi.mock("@/app/worklist/actions", () => ({ recordTrackerTotal: vi.fn(), recordGroupOutput: vi.fn() }));
vi.mock("@/app/prefs/actions", () => ({ saveUserPref: vi.fn() }));
vi.mock("@/components/FilterControls", async (original) => ({
  ...await original<typeof import("@/components/FilterControls")>(),
  useSavedFilter: (key: string) => [filters[key] ?? "", vi.fn()],
}));
vi.mock("@/components/ProgressRing", () => ({ RING_GRID: "", RingCard: () => null }));

const row = (mo: string, extra: Partial<MasterTrackerRow>, tank: Partial<MasterTrackerRow["items"]["TN"]>): MasterTrackerRow => ({
  mo, bom: `BOM-${mo}`, soi: null, customer: null, urgent: false, kva: "1000", rating: null,
  fins: null, crcSize: null, colorRal: null, sfm: null, required: 10, welded: 0, complete: 0, remaining: 10,
  achievement: 0, status: "open", hold: { onHold: false, holdNote: null, holdSinceISO: null, holdBy: null },
  priority: false, months: ["October 2026"], pendingQty: null,
  items: Object.fromEntries(ITEMS.map((it) => [it, {
    cut: 0, weld: 0, paint: 0, shp: 0, delivered: 0, osp: 0, excluded: false, eligible: true, closeoutClosed: 0,
    ...(it === "TN" ? tank : {}),
  }])) as MasterTrackerRow["items"],
  ...extra,
});

// OLD was planned before October 2026 and carried into October: its
// closings are not counted. NEW is an October plan with a counted closing.
const rows = [
  row("OLD", { months: ["July 2026", "October 2026"], closeoutExact: false }, {}),
  row("NEW", { closeoutExact: true }, { closeoutClosed: 3 }),
];

function render(extra: Partial<Parameters<typeof MasterTrackerTable>[0]> = {}) {
  return renderToStaticMarkup(createElement(MasterTrackerTable, { rows, hasClosed: false, closedTotal: 0, ...extra }));
}

beforeEach(() => {
  for (const key of Object.keys(filters)) delete filters[key];
});

describe("Close-out closings on the Plan Tracker screen", () => {
  it("each component ends with a close-out column: the count from October 2026 on, — before", () => {
    const html = render({ closeoutLog: true });
    // each head's name is followed by the sheet's ▾ (components/SheetHead.tsx)
    expect(html.match(/>Close-out<button[^>]*aria-label="Sort or filter [A-Za-z ]+ closed in the ERP"/g)).toHaveLength(ITEMS.length);
    // NEW's tank: 3 of 10 closed, a link to its rows on the Close-out log
    expect(html).toContain('title="Closed in the ERP · NEW · TN: 3 of 10 — 7 left"');
    expect(html).toContain('href="/closeout?day=all&amp;q=NEW"');
    // OLD was planned in July: not counted, not a zero
    expect(html).toContain("OLD was planned before October 2026");
    expect(html).not.toContain("Closed in the ERP · OLD");
  });

  it("links a figure to the Close-out log only for whom that tab is on", () => {
    expect(render()).not.toContain('href="/closeout');
  });

  it("is one more pick of the Dept filter: hidden once only departments are picked, shown when Close-out is picked too", () => {
    filters["tracker.deptStage"] = "Painting";
    expect(render()).not.toContain("closeout-col");
    filters["tracker.closeoutCol"] = "1";
    expect(render()).toContain("closeout-col");
  });

  it("drops the column and its pick for whom it is switched off", () => {
    const html = render({ seeCloseout: false });
    expect(html).not.toContain("closeout-col");
    expect(html).not.toContain("Closed in the ERP");
  });
});
