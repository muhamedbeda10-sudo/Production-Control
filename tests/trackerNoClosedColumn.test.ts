import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MasterTrackerTable } from "@/components/MasterTrackerTable";
import type { MasterTrackerRow } from "@/lib/tracking/trackerRows";
import { ITEMS } from "@/lib/domain/constants";

const { filters } = vi.hoisted(() => ({
  filters: {} as Record<string, string>,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/tracker" }));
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
    cut: 0, weld: 0, paint: 0, shp: 0, delivered: 0, osp: 0, excluded: false, eligible: true,
    ...(it === "TN" ? tank : {}),
  }])) as MasterTrackerRow["items"],
  ...extra,
});

const rows = [row("OLD", { months: ["July 2026", "October 2026"] }, { paint: 4 }), row("NEW", {}, { paint: 3 })];

function render(extra: Partial<Parameters<typeof MasterTrackerTable>[0]> = {}) {
  return renderToStaticMarkup(createElement(MasterTrackerTable, { rows, hasClosed: false, closedTotal: 0, ...extra }));
}

beforeEach(() => {
  for (const key of Object.keys(filters)) delete filters[key];
});

// The Closed column never showed after 09-12 (the ERP closings it read were deleted) and left the sheet 12-12 (#415);
// the Closing screen keeps the closings.
describe("the Plan Tracker has no Closed column", () => {
  it("draws no Closed head, cell or Dept pick, whatever is picked", () => {
    for (const stage of ["", "Painting"]) {
      filters["tracker.deptStage"] = stage;
      filters["tracker.closeoutCol"] = "1"; // an old saved pick is ignored
      const html = render();
      expect(html).not.toContain("closeout-col");
      expect(html).not.toMatch(/>Closed<button/);
      expect(html).not.toContain('href="/closeout');
    }
  });
});
