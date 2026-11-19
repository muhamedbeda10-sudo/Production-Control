import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LvTrackerTable } from "@/components/LvTrackerTable";
import { MasterTrackerTable } from "@/components/MasterTrackerTable";
import type { MasterTrackerRow } from "@/lib/server/masterTracker";
import { ITEMS } from "@/lib/domain/constants";
import type { LvTrackerRow } from "@/lib/server/lvTracker";
import { lvTrackerRows } from "@/lib/server/sheets";
import { filterLvTracker } from "@/lib/domain/trackerSummary";

const { filters, cards } = vi.hoisted(() => ({
  filters: {} as Record<string, string>,
  cards: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/tracker" }));
vi.mock("@/app/lv/actions", () => ({ recordLvGroupTotal: vi.fn(), recordLvTotal: vi.fn() }));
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
vi.mock("@/components/ProgressRing", () => ({ RING_GRID: "", RingCard: cards }));

const row = (mo: string, required: number, paint: number, extra: Partial<LvTrackerRow> = {}): LvTrackerRow => ({
  mo, bom: `BOM-${mo}`, soi: null, urgent: false, customer: null, product: "USS", family: "",
  fgCode: null, secItem: null, colorRal: null, ospEncloser: 0, remarks: null, materialsRemarks: null,
  state: { required, punch: required, bend: required, paint, delivered: 0 },
  complete: paint, remaining: required - paint, achievement: paint / required, status: "open",
  hold: { onHold: false, holdNote: null, holdSinceISO: null, holdBy: null },
  priority: false, months: ["October 2026"], closeoutClosed: null, mbKind: null, mbKindSet: null, parts: null, ...extra,
});
const rows = [
  row("A", 10, 5, { urgent: true }),
  row("B", 20, 20, { product: "LSS", family: "MB", months: ["September 2026"] }),
  row("C", 30, 0, { status: "closed" }),
];

function render() {
  return renderToStaticMarkup(createElement(LvTrackerTable, { rows, hasClosed: true, closedTotal: 1, editableStages: [], canStatus: false }));
}
/** The sheet the assistant makes of the LV tracker under the screen's filters. */
function sheet() {
  const f = Object.fromEntries(Object.entries(filters).map(([k, v]) => [k.replace(/^lvtracker\./, ""), v]));
  return lvTrackerRows(filterLvTracker(rows, f)) as { Required: number; Painted: number }[];
}
function paintCard() {
  return cards.mock.calls.map(([props]) => props).find((props) => props.label === "Paint");
}

beforeEach(() => {
  for (const key of Object.keys(filters)) delete filters[key];
  cards.mockReset().mockReturnValue(null);
});

describe("LV tracker view", () => {
  it("ends the stages with a close-out column in plum: the count from October 2026 on, — before", () => {
    const counted = [row("N", 10, 6, { closeoutClosed: 4 }), row("O", 10, 6, { months: ["September 2026"] })];
    const html = renderToStaticMarkup(createElement(LvTrackerTable, { rows: counted, hasClosed: false, closedTotal: 0, editableStages: [], canStatus: false }));
    // the head carries the sheet's ▾ after its name (components/SheetHead.tsx)
    expect(html).toMatch(/<th class="p-2 closeout-col"[^>]*>Close-out<button[^>]*aria-label="Sort or filter Closed in the ERP"/);
    expect(html).toContain('title="Closed in the ERP · N: 4 of 10 — 6 left"');
    expect(html).toContain("Planned before October 2026");
    // Close-out comes before Delivered
    expect(html.indexOf(">Close-out<")).toBeLessThan(html.indexOf(">Dlvd<"));
  });

  it("drops the Close-out column for whom it is switched off", () => {
    const html = renderToStaticMarkup(createElement(LvTrackerTable, { rows, hasClosed: false, closedTotal: 0, editableStages: [], canStatus: false, seeCloseout: false }));
    expect(html).not.toContain("closeout-col");
    expect(html).not.toMatch(/Closed in the ERP/);
  });

  it("keeps selected filters visible outside the phone's folded toolbar", () => {
    filters["lvtracker.q"] = "BOM-A";
    filters["lvtracker.month"] = "October 2026";
    const html = render();
    expect(html).toContain('aria-label="Active tracker filters"');
    expect(html).toContain('aria-label="Clear Search: BOM-A"');
    expect(html).toContain('aria-label="Clear Plan month: October 2026"');
    expect(html.indexOf('aria-label="Active tracker filters"')).toBeLessThan(html.indexOf('aria-expanded="false"'));
    expect(html).toContain("Open orders");
  });
  it("shows the three making stages in the cards and the sheet — a panel is not welded — and Delivered as a column of its own", () => {
    const html = render();
    expect(cards.mock.calls.map(([props]) => props.label)).toEqual(["Punch", "Bend", "Paint"]);
    expect(html).not.toMatch(/Weld/);
    expect(sheet()[0]).not.toHaveProperty("Welded");
    expect(html).toMatch(/Dlvd/);
    expect(sheet()[0]).not.toHaveProperty("Delivered");
    expect(paintCard()).toMatchObject({ done: 25, need: 30 });
  });

  it.each([
    ["q", "BOM-A", 5, 10],
    ["product", "LSS", 20, 20],
    ["family", "MB", 20, 20],
    ["month", "September 2026", 20, 20],
    ["status", "closed", 0, 30],
    ["status", "all", 25, 60],
    ["q", "no match", 0, 0],
  ])("keeps the cards and the assistant's sheet aligned with the %s filter", (key, value, done, need) => {
    filters[`lvtracker.${key}`] = value;
    render();
    expect(paintCard()).toMatchObject({ done, need });
    const visible = sheet();
    expect(visible.reduce((sum, r) => sum + r.Required, 0)).toBe(need);
    expect(visible.reduce((sum, r) => sum + r.Painted, 0)).toBe(done);
  });

  it("opens no stage cell on an order on hold — the figure stays, with why — and the running ones still open", () => {
    const onHold = { onHold: true, holdNote: "no enclosure", holdSinceISO: "2026-11-10", holdBy: "Sara" };
    // one typed stage here (punching): an order punched 4 of 10, on hold and running
    const punched = (mo: string, extra: Partial<LvTrackerRow> = {}) => row(mo, 10, 0, { state: { required: 10, punch: 4, bend: 0, paint: 0, delivered: 0 }, ...extra });
    const html = renderToStaticMarkup(createElement(LvTrackerTable, { rows: [punched("H", { hold: onHold }), punched("F")], hasClosed: false, closedTotal: 0, editableStages: ["Punching"], canStatus: false }));
    expect(html).toContain('title="Punching: 4 of 10 — 6 left · on hold: nothing is recorded on it until the hold is released"');
    expect(html.match(/type the new total/g)).toHaveLength(1);
  });

  it("opens the Punch and Bend cells, each for its key's holder: Paint only reads, and says where it is recorded", () => {
    const render = (editableStages: ("Punching" | "Bending")[]) => renderToStaticMarkup(createElement(LvTrackerTable, { rows: [row("F", 10, 5)], hasClosed: false, closedTotal: 0, editableStages, canStatus: false }));
    const both = render(["Punching", "Bending"]);
    expect(both.match(/type the new total/g)).toHaveLength(2);
    expect(both).toContain('title="Painting: 5 of 10 — 5 left · the stage holding this order back · recorded on Floor → LV Painting"');
    // bending is typed here too: its cell never says it only reads
    expect(both).not.toContain("recorded on Floor → LV Bending");
    expect(render(["Punching"]).match(/type the new total/g)).toHaveLength(1);
    expect(render(["Bending"]).match(/type the new total/g)).toHaveLength(1);
  });

  it("combines filters instead of adding their scopes together", () => {
    filters["lvtracker.product"] = "LSS";
    filters["lvtracker.q"] = "BOM-A";
    render();
    expect(paintCard()).toMatchObject({ done: 0, need: 0 });
    expect(sheet()).toEqual([]);
  });
});

describe("transformer tracker summary", () => {
  const transformerRows: MasterTrackerRow[] = rows.map((r) => ({
    ...r, kva: "1000", rating: null, fins: null, crcSize: null, colorRal: null, sfm: null,
    required: r.state.required, welded: r.state.bend, pendingQty: null,
    items: Object.fromEntries(ITEMS.map((it) => [it, {
      cut: r.state.punch, weld: r.state.bend, paint: r.state.paint, shp: r.state.paint,
      delivered: 0, osp: 0, excluded: false, eligible: true,
    }])) as MasterTrackerRow["items"],
  }));
  it.each([
    ["q", "BOM-A", 5, 10],
    ["status", "closed", 0, 30],
    ["status", "", 25, 30], // open orders by default
    ["status", "all", 25, 60],
    ["q", "no match", 0, 0],
  ])("scopes component cards to the %s filter", (key, value, done, need) => {
    filters[`tracker.${key}`] = value;
    renderToStaticMarkup(createElement(MasterTrackerTable, { rows: transformerRows, hasClosed: true, closedTotal: 0 }));
    expect(cards.mock.calls.map(([props]) => props)).toHaveLength(ITEMS.length);
    for (const [props] of cards.mock.calls) expect(props).toMatchObject({ done, need, compact: true });
  });
});
