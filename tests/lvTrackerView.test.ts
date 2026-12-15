import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LvTrackerTable } from "@/components/LvTrackerTable";
import { MasterTrackerTable } from "@/components/MasterTrackerTable";
import type { MasterTrackerRow, LvTrackerRow } from "@/lib/tracking/trackerRows";
import { ITEMS } from "@/lib/domain/constants";

const { filters, cards } = vi.hoisted(() => ({
  filters: {} as Record<string, string>,
  cards: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/tracker" }));
vi.mock("@/app/prefs/actions", () => ({ saveUserPref: vi.fn() }));
vi.mock("@/components/FilterControls", async (original) => ({
  ...await original<typeof import("@/components/FilterControls")>(),
  useSavedFilter: (key: string) => [filters[key] ?? "", vi.fn()],
}));
vi.mock("@/components/ProgressRing", () => ({ RING_GRID: "", RingCard: cards }));

const row = (mo: string, required: number, paint: number, extra: Partial<LvTrackerRow> = {}): LvTrackerRow => {
  const r: LvTrackerRow = {
    mo, bom: `BOM-${mo}`, soi: null, urgent: false, customer: null, product: "USS", family: "",
    fgCode: null, secItem: null, colorRal: null, ospEncloser: 0, remarks: null, materialsRemarks: null,
    state: { required, punch: required, bend: required, paint, delivered: 0 },
    complete: paint, remaining: required - paint, achievement: paint / required, status: "open",
    hold: { onHold: false, holdNote: null, holdSinceISO: null, holdBy: null },
    priority: false, months: ["October 2026"], mbKind: null, mbKindSet: null, parts: null, ...extra,
  };
  // a panel's case and skid, each where the panel stands (the plan counts them, #619)
  return extra.parts !== undefined ? r : { ...r, parts: [{ part: "CASE", item: "USS-CASE", state: r.state }, { part: "SKID", item: "USS-SKID", state: r.state }] };
};
const rows = [
  row("A", 10, 5, { urgent: true }),
  row("B", 20, 20, { product: "LSS", family: "MB", months: ["September 2026"] }),
  row("C", 30, 0, { status: "closed" }),
];

function render() {
  return renderToStaticMarkup(createElement(LvTrackerTable, { line: "LV", rows, hasClosed: true, closedTotal: 1 }));
}
function paintCard() {
  return cards.mock.calls.map(([props]) => props).find((props) => props.label === "Paint");
}

beforeEach(() => {
  for (const key of Object.keys(filters)) delete filters[key];
  cards.mockReset().mockReturnValue(null);
});

describe("LV tracker view", () => {
  it("ends the stages with no Closed column (#415) and no Delivered column", () => {
    const html = render();
    expect(html).not.toContain("closeout-col");
    expect(html).not.toMatch(/>Closed<button/);
    // the panels' sheet has no Delivered column
    expect(html).not.toMatch(/>Dlvd</);
  });

  it("keeps search and reset outside the folded filters and counts the extra selections once", () => {
    filters["lvtracker.q"] = "BOM-A";
    filters["lvtracker.month"] = "October 2026";
    const html = render();
    expect(html).toContain('value="BOM-A"');
    expect(html).toContain('aria-label="Clear search"');
    expect(html).toContain('aria-label="Clear Plan month"');
    expect(html).toContain('class="filter-count">1</span>');
    expect(html).toContain('aria-label="Reset filters"');
    expect(html.indexOf('aria-label="Clear search"')).toBeLessThan(html.indexOf('aria-label="Clear Plan month"'));
    expect(html.indexOf('aria-label="Reset filters"')).toBeGreaterThan(html.indexOf('aria-label="Clear Plan month"'));
  });

  it("shows Status All once, with no extra chip or active secondary filters", () => {
    filters["lvtracker.status"] = "all";
    const html = render();
    expect(html.match(/Status: All/g)).toHaveLength(1);
    expect(html).not.toContain('class="filter-count"');
    expect(html).toContain('aria-label="Clear Status"');
  });

  it("shows the three making stages in the cards — a panel is not welded — and each part on top with its stages (#619)", () => {
    const html = render();
    expect(cards.mock.calls.map(([props]) => props.label)).toEqual(["LV", "Punch", "Bend", "Paint"]);
    expect(html).not.toMatch(/Weld/);
    expect(html).not.toMatch(/Dlvd/);
    // the parts as the transformers' components: Case, then Skid, each with Punch, Bend, Paint; no part is pressed
    expect(html.indexOf(">Case<")).toBeLessThan(html.indexOf(">Skid<"));
    expect((html.match(/>Punch<button/g) ?? []).length).toBe(2);
    expect(html).not.toMatch(/>Press<button/);
    expect(paintCard()).toMatchObject({ done: 25, need: 30 });
  });

  it("puts a pressed part's Press right after its Punch, and hatches a part not on an order's plan", () => {
    const box = { required: 10, punched: 8, punch: 6, bend: 4, paint: 0, delivered: 0 };
    const html = renderToStaticMarkup(createElement(LvTrackerTable, { line: "MB", rows: [
      row("M", 10, 0, { family: "MB", product: "DMB", mbKind: "D", parts: [{ part: "BOX", item: "MB-BOX", state: box }, { part: "HNG", item: "MB-HNG", state: { required: 30, punch: 30, bend: 9, paint: 0, delivered: 0 } }] }),
      row("N", 10, 0, { family: "MB", product: "DMB", mbKind: "D", parts: [{ part: "BOX", item: "MB-BOX", state: box }] }),
    ], hasClosed: false, closedTotal: 0 }));
    expect(html.indexOf(">Box assy<")).toBeLessThan(html.indexOf(">Hinge cover<"));
    expect(html.indexOf(">Punch<button")).toBeLessThan(html.indexOf(">Press<button"));
    expect(html.indexOf(">Press<button")).toBeLessThan(html.indexOf(">Bend<button"));
    // the punch still short of the order carries the outline, as the parts' rows did
    expect(html).toContain('title="Box assy · Punching: 8 of 10 — 2 left · the stage holding this order back · recorded from the papers"');
    expect(html).toContain('title="Box assy · Pressing: 6 of 10 — 4 left · recorded from the papers"');
    expect(html).toContain('title="Hinge cover is not on this order&#x27;s plan"');
  });

  it.each([
    ["q", "BOM-A", 5, 10],
    ["product", "LSS", 20, 20],
    ["month", "September 2026", 20, 20],
    ["status", "closed", 0, 30],
    ["status", "all", 25, 60],
    ["q", "no match", 0, 0],
  ])("keeps the cards aligned with the %s filter", (key, value, done, need) => {
    filters[`lvtracker.${key}`] = value;
    render();
    expect(paintCard()).toMatchObject({ done, need });
    // the panels card: the rows' Required and Done (each fixture row is Done as far as it is painted)
    expect(cards.mock.calls.map(([props]) => props).find((props) => props.label === "LV")).toMatchObject({ done, need, name: "LV Panels" });
  });

  it("opens no stage cell — every stage is recorded from the papers — and an order on hold says so", () => {
    const onHold = { onHold: true, holdNote: "no enclosure", holdSinceISO: "2026-11-10", holdBy: "Sara" };
    const punched = (mo: string, extra: Partial<LvTrackerRow> = {}) => row(mo, 10, 0, { state: { required: 10, punch: 4, bend: 0, paint: 0, delivered: 0 }, ...extra });
    const html = renderToStaticMarkup(createElement(LvTrackerTable, { line: "LV", rows: [punched("H", { hold: onHold }), punched("F")], hasClosed: false, closedTotal: 0 }));
    expect(html).toContain('title="Case · Punching: 4 of 10 — 6 left · on hold: nothing is recorded on it until the hold is released · recorded from the papers"');
    expect(html).not.toMatch(/type the new total/);
    expect(html).not.toMatch(/<input[^>]*type="number"/);
  });

  it("says on every stage where it is recorded", () => {
    const html = renderToStaticMarkup(createElement(LvTrackerTable, { line: "LV", rows: [row("F", 10, 5)], hasClosed: false, closedTotal: 0 }));
    expect(html).toContain("recorded from the papers");
    expect(html).toContain("recorded from the papers");
    expect(html).toContain('title="Case · Painting: 5 of 10 — 5 left · the stage holding this order back · recorded from the papers"');
  });

  it("combines filters instead of adding their scopes together", () => {
    filters["lvtracker.product"] = "LSS";
    filters["lvtracker.q"] = "BOM-A";
    render();
    expect(paintCard()).toMatchObject({ done: 0, need: 0 });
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
    // the transformers card first (Beda 15-12), then one per component; Done = painted in these rows
    expect(cards.mock.calls.map(([props]) => props.label)).toEqual(["TR", ...ITEMS]);
    for (const [props] of cards.mock.calls) expect(props).toMatchObject({ done, need, compact: true });
  });
});
