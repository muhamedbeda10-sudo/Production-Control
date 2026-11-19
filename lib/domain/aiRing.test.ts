import { describe, expect, it } from "vitest";
import { PRODUCT_LINES } from "./lines";
import { AI_RING_CHOICES, AI_RING_LOOKS, AI_RING_LOOK_DEFS, DEFAULT_AI_RING_LOOK, parseAiRingLook, ringLookFor, ringSpotSide, appActionOfItem, AI_RING_INNER, AI_RING_MAX, DEFAULT_AI_RING, parseAiRing, ringAim, ringArcPath, ringCentre, ringChoicesFor, ringCount, ringSlicePath, ringSpots, ringItemKind, ringPositions, ringTilesFor, tileLabel, validateAiRing } from "./aiRing";
import { AI_RING_PAGES, RING_PAGES, ringPageOf, ringPagesFor, type RingPageAccess } from "./ringPages";
import { TABS, tabForPath } from "./tabs";

/** Two rings to lay tiles on: the inner band, and the outer round it. */
const BANDS = { inner: { r0: 50, r1: 150 }, outer: { r0: 150, r1: 250 } };

describe("the AI ring", () => {
  it("defaults to eight tiles the ring may hold", () => {
    expect(DEFAULT_AI_RING).toHaveLength(AI_RING_INNER);
    for (const id of DEFAULT_AI_RING) expect(AI_RING_CHOICES).toContain(id);
    expect(AI_RING_CHOICES).toContain("saved");
    // the scan's camera opens only from a tap in the chat itself
    expect(AI_RING_CHOICES).not.toContain("scan");
    expect(AI_RING_CHOICES.indexOf("saved")).toBe(AI_RING_CHOICES.indexOf("report") + 1);
  });
  it("reads a kept ring, dropping what is unknown or repeated, at most sixteen", () => {
    expect(parseAiRing(null)).toBeNull();
    expect(parseAiRing("")).toBeNull();
    expect(parseAiRing("nope, x")).toBeNull();
    expect(parseAiRing("chart, report,chart,nope")).toEqual(["chart", "report"]);
    expect(parseAiRing(AI_RING_CHOICES.join(","))).toHaveLength(AI_RING_MAX);
  });
  it("checks what a form picked", () => {
    expect(validateAiRing(["report", "report", "chart"])).toEqual({ ids: ["report", "chart"] });
    expect(validateAiRing([])).toHaveProperty("error");
    expect(validateAiRing(["nope"])).toHaveProperty("error");
    expect(validateAiRing(AI_RING_CHOICES.slice(0, AI_RING_MAX + 1))).toHaveProperty("error");
    expect(validateAiRing(["report", "chart"], ["report"])).toEqual({ error: expect.stringContaining("Draw a chart") });
    expect(validateAiRing(["report", "nope"])).toEqual({ error: expect.stringContaining("nope") });
  });
  it("takes the person's own ring, else the plant's, else the default — less what they cannot do", () => {
    const allowed = ["report", "chart", "briefing", "excel"] as const;
    expect(ringTilesFor({ personal: "excel,whatif", plant: "chart", allowed: [...allowed] })).toEqual(["excel"]);
    expect(ringTilesFor({ personal: null, plant: "chart,report", allowed: [...allowed] })).toEqual(["chart", "report"]);
    expect(ringTilesFor({ personal: "", plant: null, allowed: [...allowed] })).toEqual(["report", "chart", "briefing", "excel"]);
  });
  it("names each tile", () => {
    expect(tileLabel("saved")).toBe("Run a saved report");
    expect(tileLabel("report")).toBe("Build a report");
  });
  it("drops unknown ids from a kept ring", () => {
    expect(parseAiRing("nope:run,report,nope")).toEqual(["report"]);
    expect(ringChoicesFor({ tiles: ["chart", "report"] })).toEqual(["report", "chart", "app:search"]);
  });
  it("holds the search that opens from anywhere, open to every account", () => {
    expect(AI_RING_CHOICES).toContain("app:search");
    expect(ringItemKind("app:search")).toBe("app");
    expect(appActionOfItem("app:search")).toBe("app:search");
    expect(appActionOfItem("report")).toBeNull();
    expect(tileLabel("app:search")).toBe("Search");
    // with no assistant and no page: the search alone
    expect(ringChoicesFor({ tiles: [] })).toEqual(["app:search"]);
    expect(parseAiRing("app:search,chart")).toEqual(["app:search", "chart"]);
    expect(validateAiRing(["app:search"], ["app:search"])).toEqual({ ids: ["app:search"] });
  });
  it("holds pages too, each opened at once", () => {
    for (const id of AI_RING_PAGES) expect(AI_RING_CHOICES).toContain(id);
    expect(new Set(RING_PAGES.map((p) => p.id)).size).toBe(RING_PAGES.length);
    expect(ringItemKind("page:tracker")).toBe("page");
    expect(ringItemKind("report")).toBe("tile");
    expect(ringPageOf("page:tracker")?.href).toBe("/tracker");
    expect(ringPageOf("page:lv-painting")?.href).toBe("/worklist/painting?line=LV");
    // the panels are no longer welded: no such page, and a ring that kept it drops it
    expect(ringPageOf("page:lv-welding")).toBeNull();
    expect(parseAiRing("page:lv-welding,page:welding")).toEqual(["page:welding"]);
    expect(ringPageOf("report")).toBeNull();
    expect(tileLabel("page:handover")).toBe("Daily log");
    expect(parseAiRing("page:tracker,report,page:nope")).toEqual(["page:tracker", "report"]);
    expect(validateAiRing(["page:tracker", "chart"])).toEqual({ ids: ["page:tracker", "chart"] });
    expect(validateAiRing(["page:users"], ["page:tracker"])).toEqual({ error: expect.stringContaining("Users & Permissions") });
    expect(ringChoicesFor({ tiles: ["chart"], pages: ["page:tracker"] })).toEqual(["chart", "app:search", "page:tracker"]);
    expect(ringTilesFor({ personal: "page:settings,page:tracker,chart", plant: null, allowed: ["chart", "page:tracker"] })).toEqual(["page:tracker", "chart"]);
  });
  it("opens a page only to whoever's menus list it", () => {
    const base: RingPageAccess = { hidden: new Set(), line: "TR", machinePlanning: true, isAdmin: false, isOwner: false, perms: new Set(), ai: false };
    const of = (o: Partial<RingPageAccess>) => ringPagesFor({ ...base, ...o });
    const plain = of({});
    expect(plain).toContain("page:tracker");
    expect(plain).toContain("page:cut");
    for (const id of ["page:settings", "page:workers", "page:users", "page:ai", "page:machines"]) expect(plain).not.toContain(id);
    // the panels' Punching — a machine board and nothing else — and the machine list ride on machine planning
    expect(of({ machinePlanning: false, isAdmin: true, perms: new Set(["machines.manage"]) })).not.toEqual(expect.arrayContaining(["page:lv-punching"]));
    expect(of({ machinePlanning: false, perms: new Set(["machines.manage"]) })).not.toContain("page:machines");
    const unplanned = of({ machinePlanning: false });
    expect(unplanned).not.toContain("page:lv-punching");
    // the Floor pages that record their department stand without it — Fabrication's with its lines
    for (const id of ["page:cut", "page:welding", "page:shotblast", "page:painting", "page:lv-bending", "page:lv-painting"]) expect(unplanned, id).toContain(id);
    expect(plain).toEqual(expect.arrayContaining(["page:cut", "page:lv-punching", "page:lv-bending", "page:lv-painting"]));
    // a tool with its own key follows the key, admins included
    expect(of({ perms: new Set(["workers.manage"]) })).toContain("page:workers");
    expect(of({ isAdmin: true })).not.toContain("page:workers");
    expect(of({ isAdmin: true })).toEqual(expect.arrayContaining(["page:settings", "page:orders", "page:standard-times"]));
    expect(of({ isAdmin: true })).not.toContain("page:users");
    expect(of({ isOwner: true })).toEqual(expect.arrayContaining(["page:users", "page:ai-settings"]));
    expect(of({ ai: true })).toContain("page:ai");
    // a screen switched off leaves the ring; the panels' painting is its own screen
    const off = of({ hidden: new Set(["tracker", "tracker.lv", "worklist.lv-painting"]) });
    for (const id of ["page:tracker", "page:lv-painting"]) expect(off).not.toContain(id);
    expect(AI_RING_PAGES).toContain("page:closeout");
    expect(AI_RING_PAGES).toContain("page:dash-closeout");
    expect(of({ hidden: new Set(["closeout"]) })).not.toContain("page:closeout");
    // the Plan Tracker is a screen per line: with one line's off, the page opens on the other's
    expect(of({ hidden: new Set(["tracker"]) })).toContain("page:tracker");
    expect(of({ hidden: new Set(["tracker.lv"]), line: "LV" })).toContain("page:tracker");
    expect(off).toContain("page:painting");
    expect(off).toContain("page:handover");
  });
  it("keeps every catalogued screen's page on the list", () => {
    // each screen of the tabs catalogue has a page on the ring — but the
    // machines' worklist, which no menu lists
    // (a page whose address names no line opens on the person's own: the
    // Plan Tracker's one page is both lines' screens)
    const covered = new Set(RING_PAGES.flatMap((p) => PRODUCT_LINES.map((l) => tabForPath(p.href, l)?.id)));
    for (const t of TABS) if (t.paths.length > 0 && t.id !== "worklist.machines") expect(covered, t.id).toContain(t.id);
  });
  it("puts the tiles past the first eight on a second ring", () => {
    const ids = AI_RING_CHOICES.slice(0, 11);
    expect(validateAiRing(ids)).toEqual({ ids });
    expect(ringCount(8)).toBe(1);
    expect(ringCount(9)).toBe(2);
    const both = ringSpots(ids, { ...BANDS, paged: false, page: 0 });
    expect(both).toHaveLength(11);
    expect(both.slice(0, 8).map((s) => s.key)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(both.slice(8).every((s) => s.key === null)).toBe(true);
    expect(both[0]).toMatchObject({ id: ids[0], x: 0, y: -100 });
    // the outer ring: on its own radius, half a step round from the inner
    expect(Math.round(Math.hypot(both[8].x, both[8].y))).toBe(200);
    expect(both[8]).toMatchObject({ r0: 150, r1: 250 });
    expect(both[8].x).toBeGreaterThan(0);
    expect(both[8].y).toBeLessThan(0);
    // no room for both: one ring at a time, the keys on the one on screen
    const p0 = ringSpots(ids, { ...BANDS, paged: true, page: 0 });
    const p1 = ringSpots(ids, { ...BANDS, paged: true, page: 1 });
    expect(p0.map((s) => s.id)).toEqual(ids.slice(0, 8));
    expect(p1.map((s) => s.id)).toEqual(ids.slice(8));
    expect(p1.map((s) => s.key)).toEqual([1, 2, 3]);
    expect(p1[0]).toMatchObject({ x: 0, y: -100 });
    // a second page with nothing on it shows the first
    expect(ringSpots(ids.slice(0, 4), { ...BANDS, paged: true, page: 1 }).map((s) => s.id)).toEqual(ids.slice(0, 4));
  });
  it("aims at the slice the pointer is on, and at none elsewhere", () => {
    const spots = ringSpots(AI_RING_CHOICES.slice(0, 10), { ...BANDS, paged: false, page: 0 });
    // on the centre
    expect(ringAim(spots, 5, -10, 40)).toBeNull();
    expect(ringAim(spots, 29, 29, 40)).toBeNull();
    expect(ringAim(spots, 0, -60, 40)).toBe(0);
    expect(ringAim(spots, 90, 5, 40)).toBe(2);
    expect(ringAim(spots, -70, 70, 40)).toBe(5);
    // a slice's far corner is still its own, not the outer ring's beside it
    expect(ringAim(spots, Math.cos(-Math.PI / 2 + 0.35) * 145, Math.sin(-Math.PI / 2 + 0.35) * 145, 40)).toBe(0);
    // the outer ring's tile, further out — and a little past its edge
    expect(ringAim(spots, spots[8].x + 4, spots[8].y - 6, 40)).toBe(8);
    expect(ringAim(spots, spots[8].x * 1.3, spots[8].y * 1.3, 40)).toBe(8);
    // far from every tile: letting go there picks nothing
    expect(ringAim(spots, 0, -400, 40)).toBeNull();
    expect(ringAim([], 100, 0, 40)).toBeNull();
    // one ring alone: past its edge still points at its slice
    const one = ringSpots(AI_RING_CHOICES.slice(0, 4), { ...BANDS, paged: false, page: 0 });
    expect(ringAim(one, 0, 170, 40)).toBe(2);
    expect(ringAim(one, 0, 200, 40)).toBeNull();
  });
  it("draws each tile as a slice of its ring", () => {
    const [top, right] = ringSpots(AI_RING_CHOICES.slice(0, 4), { ...BANDS, paged: false, page: 0 });
    expect(top).toMatchObject({ r0: 50, r1: 150 });
    expect(top.a1 - top.a0).toBeCloseTo(Math.PI / 2);
    expect(right.a0).toBeCloseTo(top.a1);
    // from the outer edge's start, round it, in to the inner edge and back
    expect(ringSlicePath(right)).toBe("M106.1 -106.1A150 150 0 0 1 106.1 106.1L35.4 35.4A50 50 0 0 0 35.4 -35.4Z");
    expect(ringArcPath(right, 150)).toBe("M106.1 -106.1A150 150 0 0 1 106.1 106.1");
    // a gap pulls both sides in
    expect(ringSlicePath(right, 4)).not.toBe(ringSlicePath(right));
    // a tile alone on its ring is the whole band: two circles, the inner one the hole
    const [alone] = ringSpots(AI_RING_CHOICES.slice(0, 1), { ...BANDS, paged: false, page: 0 });
    expect(ringSlicePath(alone, 4)).toBe("M0 -150A150 150 0 1 1 0 150A150 150 0 1 1 0 -150ZM0 -50A50 50 0 1 0 0 50A50 50 0 1 0 0 -50Z");
    expect(ringArcPath(alone, 150, 4)).toBe("M0 -150A150 150 0 1 1 0 150A150 150 0 1 1 0 -150Z");
    // a slice wider than a half turn takes the long way round
    const wide = { a0: 0, a1: (4 * Math.PI) / 3, r0: 50, r1: 150 };
    expect(ringSlicePath(wide)).toContain("A150 150 0 1 1");
  });
  it("lays the tiles clockwise from the top and keeps the ring on the screen", () => {
    const p = ringPositions(4, 100);
    expect(p).toEqual([{ x: 0, y: -100 }, { x: 100, y: 0 }, { x: 0, y: 100 }, { x: -100, y: 0 }]);
    expect(ringCentre({ x: 10, y: 500 }, { w: 1000, h: 800 }, 150)).toEqual({ x: 150, y: 500 });
    expect(ringCentre({ x: 990, y: 790 }, { w: 1000, h: 800 }, 150)).toEqual({ x: 850, y: 650 });
    expect(ringCentre({ x: 10, y: 10 }, { w: 200, h: 800 }, 150)).toEqual({ x: 100, y: 150 });
  });
});

describe("the ring's looks", () => {
  it("keeps a look only if the ring has it, and falls back: the person's, the plant's, slices", () => {
    expect(parseAiRingLook("tags")).toBe("tags");
    expect(parseAiRingLook(" quiet ")).toBe("quiet");
    expect(parseAiRingLook("hexagons")).toBeNull();
    expect(parseAiRingLook(null)).toBeNull();
    expect(ringLookFor({ personal: "small", plant: "tags" })).toBe("small");
    expect(ringLookFor({ personal: null, plant: "tags" })).toBe("tags");
    expect(ringLookFor({ personal: "gone", plant: null })).toBe(DEFAULT_AI_RING_LOOK);
  });

  it("draws every look inside its own reach, the tiles clear of the hub", () => {
    for (const look of AI_RING_LOOKS) {
      const d = AI_RING_LOOK_DEFS[look];
      expect(d.inner.r0, look).toBeGreaterThanOrEqual(d.hub);
      expect(d.reach, look).toBeGreaterThanOrEqual(d.inner.r1);
      if (d.outer) {
        expect(d.outer.r0, look).toBeGreaterThanOrEqual(d.inner.r1);
        expect(d.reach2, look).toBeGreaterThanOrEqual(d.outer.r1);
      }
    }
  });

  it("writes a name away from the centre: right of a tile on the right, left on the left, over the top one, under the bottom one", () => {
    const spots = ringSpots(["report", "chart", "briefing", "problems", "dispatch", "bottleneck", "excel", "whatif"], { inner: { r0: 60, r1: 120 }, outer: { r0: 130, r1: 190 }, paged: false, page: 0 });
    expect(spots.map((sp) => ringSpotSide(sp).side)).toEqual(["cu", "l", "l", "l", "c", "r", "r", "r"]);
    expect(ringSpotSide(spots[2]).ux).toBeCloseTo(1);
    expect(ringSpotSide(spots[4]).uy).toBeCloseTo(1);
  });
});
