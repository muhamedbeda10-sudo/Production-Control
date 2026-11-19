import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MasterTrackerTable } from "@/components/MasterTrackerTable";
import type { MasterTrackerRow } from "@/lib/server/masterTracker";
import { ITEMS } from "@/lib/domain/constants";

// The Plan Tracker is where production is recorded: each stage column opens
// for the person holding its department's key — on an MO row and on a
// merged BOM row, which spreads over the BOM's MOs (the weekly plan first).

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
vi.mock("@/components/ProgressRing", () => ({ RING_GRID: "", RingCard: () => null }));

const row = (mo: string, bom: string): MasterTrackerRow => ({
  mo, bom, soi: null, customer: null, urgent: false, kva: "1000", rating: null,
  fins: null, crcSize: null, colorRal: null, sfm: null, required: 10, welded: 4, complete: 2, remaining: 8,
  achievement: 0.2, status: "open", hold: { onHold: false, holdNote: null, holdSinceISO: null, holdBy: null },
  priority: false, months: ["October 2026"], pendingQty: null,
  items: Object.fromEntries(ITEMS.map((it) => [it, { cut: 6, weld: 4, paint: 3, shp: 3, delivered: 2, osp: 0, excluded: false, eligible: true }])) as MasterTrackerRow["items"],
});

/** Every stage cell that opens an editor: its aria-label ("<stage> <item> for <MO>: <n>"). */
function editableCells(html: string): string[] {
  return [...html.matchAll(/<button[^>]*aria-label="([^"]+ for (?:every MO of )?[^"]+: \d+)"/g)].map((m) => m[1]);
}

function render(editableDepts: string[], rows = [row("MO-1", "B-1")]) {
  return renderToStaticMarkup(createElement(MasterTrackerTable, { rows, hasClosed: false, closedTotal: 0, editableDepts }));
}

describe("the Plan Tracker's stage cells", () => {
  it("open no editor without a department's key — the figures still show", () => {
    const html = render([]);
    expect(editableCells(html)).toEqual([]);
    expect(html).not.toContain("stage-editable");
    expect(html).toContain("Welding · TN: 4 of 10");
  });

  it("open each column the person holds the key of, on a single MO's row", () => {
    const cells = editableCells(render(["Welding"]));
    expect(cells.length).toBeGreaterThan(0);
    for (const c of cells) expect(c).toMatch(/^Welding [A-Z]{2} for MO-1: 4$/);
  });

  it("open a merged BOM row's cells too — a total spread over the BOM's MOs", () => {
    const html = render(["Cut"], [row("MO-1", "B-1"), row("MO-2", "B-1")]);
    expect(editableCells(html).some((c) => c.includes("every MO of B-1"))).toBe(true);
  });
});

describe("an order on hold on the Plan Tracker", () => {
  const held = (mo: string, bom: string): MasterTrackerRow => ({ ...row(mo, bom), hold: { onHold: true, holdNote: "no steel", holdSinceISO: "2026-11-10", holdBy: "Sara" } });

  it("opens no stage cell, whatever keys the person holds — the figure stays, with why", () => {
    const html = render(["Cut", "Welding"], [held("MO-1", "B-1")]);
    expect(editableCells(html)).toEqual([]);
    expect(html).not.toContain("stage-editable");
    expect(html).toContain("Welding · TN: 4 of 10 — 6 left · on hold: nothing is recorded on it until the hold is released");
  });

  it("keeps a merged row open while one of its MOs is free, saying how many take no part", () => {
    const html = render(["Cut"], [held("MO-1", "B-1"), row("MO-2", "B-1")]);
    expect(editableCells(html).some((c) => c.includes("every MO of B-1"))).toBe(true);
    expect(html).toContain("distributed over its 1 MO in order (1 on hold takes no part)");
  });

  it("closes a merged row whose every MO is on hold", () => {
    const html = render(["Cut"], [held("MO-1", "B-1"), held("MO-2", "B-1")]);
    expect(editableCells(html)).toEqual([]);
    expect(html).toContain("B-1 · TC: every MO is on hold: nothing is recorded on them until one is released");
  });
});
