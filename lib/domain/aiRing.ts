// The AI ring: up to sixteen of the assistant's tiles — and of the app's pages ("page:tracker", …, opened at
// once — lib/domain/ringPages), and the search that opens from anywhere
// ("app:search", the bar's magnifier and Ctrl+K) — in a circle, opened from any page — a middle click on
// a computer, a long press on an empty spot on a phone — for whoever holds
// its key (AI_RING_PERM, on AI assistant settings).
// The first eight sit on the ring itself, the rest on a second ring round it
// (one ring at a time where the screen has no room for both), each tile a
// slice of its ring. A tile is
// picked by a click — or in one move: press, drag towards it, let go (ringAim).
// The admin sets the plant's tiles on Settings; each person may keep their
// own instead (the ring's Customize), and go back to the plant's.
// Pure: the ids are kept as "report,chart,…" and read back here.

import { AI_QUICK_ACTIONS, type AiQuickId } from "./aiQuickActions";
import { AI_RING_PAGES, ringPageOf, type PageRingItem } from "./ringPages";
import { AI_RING_LOOK_PREF_KEYS, AI_RING_PREF_KEYS } from "./userPrefs";

export const AI_RING_PERM = "ai.ring";
/** The tiles of the first ring — the ones the keys 1–8 pick. */
export const AI_RING_INNER = 8;
/** Both rings together. */
export const AI_RING_MAX = 16;
/** The person's own ring (lib/domain/userPrefs). */
export const AI_RING_PREF_KEY = AI_RING_PREF_KEYS[0];

/** Every tile the ring may hold, in the tiles' own order — the saved
 *  reports' tile after the report one, as the chat shows them. Not the scan:
 *  its camera opens only straight from a tap in the chat. */
export const AI_RING_TILES: readonly AiQuickId[] = AI_QUICK_ACTIONS.flatMap((a) => (a.id === "report" ? [a.id, "saved" as const] : a.id === "scan" ? [] : [a.id]));

/** Something the app itself does at once, open to every account: the search
 *  that opens from anywhere (components/GlobalSearch.tsx). */
export const AI_RING_APP = ["app:search"] as const;
export type AppRingItem = (typeof AI_RING_APP)[number];
const APP_LABEL: Record<AppRingItem, string> = { "app:search": "Search" };
/** What the ring holds: an assistant tile, a page, or the app's search. */
export type AiRingItem = AiQuickId | PageRingItem | AppRingItem;
/** Which of the three an item is. */
export type AiRingKind = "tile" | "page" | "app";
export const ringItemKind = (item: AiRingItem): AiRingKind => (item.startsWith("page:") ? "page" : item.startsWith("app:") ? "app" : "tile");
/** The app's own action a ring item is, or null. */
export const appActionOfItem = (item: AiRingItem): AppRingItem | null => ((AI_RING_APP as readonly string[]).includes(item) ? (item as AppRingItem) : null);

/** Everything the ring may hold: the assistant's tiles, then the search, then the pages. */
export const AI_RING_CHOICES: readonly AiRingItem[] = [...AI_RING_TILES, ...AI_RING_APP, ...AI_RING_PAGES];

/** The ring before the admin sets one: the questions asked most. */
export const DEFAULT_AI_RING: readonly AiRingItem[] = ["report", "chart", "briefing", "problems", "dispatch", "bottleneck", "excel", "whatif"];

const isChoice = (v: string): v is AiRingItem => (AI_RING_CHOICES as readonly string[]).includes(v);

/** A kept ring ("report,chart,…") as its tiles — unknown ones and repeats
 *  dropped, at most sixteen; null when nothing was kept (or nothing of it is left). */
export function parseAiRing(raw: string | null | undefined): AiRingItem[] | null {
  if (raw == null) return null;
  const ids = [...new Set(String(raw).split(",").map((s) => s.trim()).filter(isChoice))].slice(0, AI_RING_MAX);
  return ids.length ? ids : null;
}

/** Tiles picked on a form, checked: each one the ring may hold (and, given
 *  `allowed`, one open to this person), none twice, one to sixteen. */
export function validateAiRing(input: readonly string[], allowed?: readonly AiRingItem[]): { ids: AiRingItem[] } | { error: string } {
  const ids: AiRingItem[] = [];
  for (const raw of input) {
    const v = String(raw).trim();
    if (!isChoice(v)) return { error: `"${v}" is not one of the ring's tiles.` };
    if (allowed && !allowed.includes(v)) return { error: `"${tileLabel(v)}" is not open to you.` };
    if (!ids.includes(v)) ids.push(v);
  }
  if (ids.length === 0) return { error: "Pick at least one tile." };
  if (ids.length > AI_RING_MAX) return { error: `At most ${AI_RING_MAX} tiles.` };
  return { ids };
}

/** The ring a person sees: their own if they kept one, else the plant's, else
 *  the default — less what is not open to them (`allowed`: the tiles their
 *  assistant can do, the pages open to them). */
export function ringTilesFor(o: { personal: string | null | undefined; plant: string | null | undefined; allowed: readonly AiRingItem[] }): AiRingItem[] {
  const picked = parseAiRing(o.personal) ?? parseAiRing(o.plant) ?? DEFAULT_AI_RING;
  return picked.filter((id) => o.allowed.includes(id));
}

/** A tile's name on the ring and its editor. */
export function tileLabel(id: AiRingItem): string {
  const page = ringPageOf(id);
  if (page) return page.label;
  const app = appActionOfItem(id);
  if (app) return APP_LABEL[app];
  return id === "saved" ? "Run a saved report" : AI_QUICK_ACTIONS.find((a) => a.id === id)?.label ?? id;
}

/** What is open to a person on the ring: the assistant's tiles their
 *  assistant can do (quickIdsFor; the saved reports' only with one saved),
 *  then the search (every account's), then the pages their menus list
 *  (ringPagesFor). */
export function ringChoicesFor(o: { tiles: readonly AiQuickId[]; pages?: readonly PageRingItem[] }): AiRingItem[] {
  return [...AI_RING_TILES.filter((id) => o.tiles.includes(id)), ...AI_RING_APP, ...(o.pages ?? [])];
}

// ---- the ring's look ----

/** The looks the ring can wear. The plant's is set on Settings → AI ring;
 *  each person may keep their own from the ring's Customize. */
export const AI_RING_LOOKS = ["slices", "discs", "out", "plate", "tags", "quiet", "tiles", "small"] as const;
export type AiRingLook = (typeof AI_RING_LOOKS)[number];
export const DEFAULT_AI_RING_LOOK: AiRingLook = "slices";
/** The person's own look (lib/domain/userPrefs). */
export const AI_RING_LOOK_PREF_KEY = AI_RING_LOOK_PREF_KEYS[0];

/** A look as the ring draws it, in px from the centre. */
export interface RingLookDef {
  label: string;
  hint: string;
  /** The centre button's radius. */
  hub: number;
  /** The first ring's band: its tiles sit on the middle of it. */
  inner: RingBand;
  /** The second ring's band — null where the look shows one ring at a time
   *  (its names would sit on the other ring's tiles). */
  outer: RingBand | null;
  /** How far the look reaches from the centre, names included: one ring, and both. */
  reach: number;
  reach2: number;
  /** The hub names the tile under the pointer, with its key. */
  readout: boolean;
}

export const AI_RING_LOOK_DEFS: Record<AiRingLook, RingLookDef> = {
  slices: { label: "Slices", hint: "One disc cut into slices, each a big button with its icon and name inside.", hub: 50, inner: { r0: 58, r1: 168 }, outer: { r0: 172, r1: 276 }, reach: 176, reach2: 284, readout: true },
  discs: { label: "Discs", hint: "Round tiles in their colours, each name under its tile.", hub: 26, inner: { r0: 90, r1: 158 }, outer: null, reach: 200, reach2: 200, readout: false },
  out: { label: "Names outside", hint: "Round tiles, each name written outwards from its tile so none covers another.", hub: 26, inner: { r0: 68, r1: 132 }, outer: null, reach: 224, reach2: 224, readout: false },
  plate: { label: "Plate", hint: "Icons only on one plate; the centre names the tile under the pointer.", hub: 56, inner: { r0: 82, r1: 142 }, outer: { r0: 146, r1: 206 }, reach: 162, reach2: 226, readout: true },
  tags: { label: "Tags", hint: "Each icon and its name in one capsule that opens to the left or the right.", hub: 25, inner: { r0: 69, r1: 127 }, outer: null, reach: 222, reach2: 222, readout: false },
  quiet: { label: "Quiet", hint: "Plain tiles with the colour in the icon and a thin ring; a tile fills in when pointed at.", hub: 24, inner: { r0: 68, r1: 132 }, outer: null, reach: 224, reach2: 224, readout: false },
  tiles: { label: "Squares", hint: "Rounded squares with the name inside, like the menus' tiles.", hub: 28, inner: { r0: 100, r1: 184 }, outer: null, reach: 196, reach2: 196, readout: false },
  small: { label: "Small", hint: "A tight ring of icons with the name on one strip under it — the least of the screen.", hub: 23, inner: { r0: 55, r1: 113 }, outer: { r0: 113, r1: 165 }, reach: 190, reach2: 240, readout: false },
};

const isLook = (v: string): v is AiRingLook => (AI_RING_LOOKS as readonly string[]).includes(v);

/** A kept look, or null when none (or one the ring no longer has) is kept. */
export function parseAiRingLook(raw: string | null | undefined): AiRingLook | null {
  const v = String(raw ?? "").trim();
  return isLook(v) ? v : null;
}

/** The look a person's ring wears: their own if they kept one, else the plant's, else the default. */
export function ringLookFor(o: { personal: string | null | undefined; plant: string | null | undefined }): AiRingLook {
  return parseAiRingLook(o.personal) ?? parseAiRingLook(o.plant) ?? DEFAULT_AI_RING_LOOK;
}

/** Where a tile's name goes when it is written outside its tile: to the
 *  right of a tile on the right half ("l": the name starts at the tile), to
 *  the left on the left half ("r"), under one at the bottom ("c"), over one
 *  at the top ("cu") — and the tile's direction from the centre. */
export function ringSpotSide(sp: { a0: number; a1: number }): { side: "l" | "r" | "c" | "cu"; ux: number; uy: number } {
  const mid = (sp.a0 + sp.a1) / 2;
  const ux = Math.cos(mid);
  const uy = Math.sin(mid);
  return { side: ux > 0.3 ? "l" : ux < -0.3 ? "r" : uy < 0 ? "cu" : "c", ux, uy };
}

/** Where each of n tiles sits around the centre, clockwise from the top
 *  (turned on by `turn` radians): its offset in px for a ring of this radius. */
export function ringPositions(n: number, radius: number, turn = 0): { x: number; y: number }[] {
  return Array.from({ length: n }, (_, i) => {
    const a = ringAngle(i, n, turn);
    return { x: Math.round(Math.cos(a) * radius), y: Math.round(Math.sin(a) * radius) };
  });
}

/** The angle (radians) of the i-th of n tiles: clockwise from the top, turned on by `turn`. */
const ringAngle = (i: number, n: number, turn: number) => -Math.PI / 2 + turn + (2 * Math.PI * i) / Math.max(1, n);

/** One ring's band: from its inner edge to its outer one, in px from the centre. */
export interface RingBand { r0: number; r1: number }

/** A tile as the ring draws it — a slice of its ring's band: where its icon
 *  and name sit from the centre (the middle of the slice), the slice itself
 *  (from angle `a0` to `a1` in radians, clockwise, between `r0` and `r1`), and
 *  the key that picks it (1–8, the ring on screen's first eight). */
export interface RingSpot extends RingBand { id: AiRingItem; x: number; y: number; key: number | null; a0: number; a1: number }

/** How many rings these tiles make: one, or two past the first eight. */
export const ringCount = (n: number): 1 | 2 => (n > AI_RING_INNER ? 2 : 1);

/** The tiles as drawn. With room for both rings: the first eight on the inner
 *  band, the rest on the outer, set half a step round so no two line up.
 *  `paged` (no room): one ring at a time on the inner band — `page` 0 the
 *  first eight, 1 the rest — and the keys pick the ring on screen. */
export function ringSpots(tiles: readonly AiRingItem[], o: { inner: RingBand; outer: RingBand; paged: boolean; page: number }): RingSpot[] {
  const first = tiles.slice(0, AI_RING_INNER);
  const rest = tiles.slice(AI_RING_INNER, AI_RING_MAX);
  const ring = (ids: readonly AiRingItem[], band: RingBand, turn: number, keyed: boolean): RingSpot[] => {
    const at = ringPositions(ids.length, (band.r0 + band.r1) / 2, turn);
    const half = Math.PI / Math.max(1, ids.length);
    return ids.map((id, i) => {
      const mid = ringAngle(i, ids.length, turn);
      return { id, ...at[i], key: keyed ? i + 1 : null, a0: mid - half, a1: mid + half, r0: band.r0, r1: band.r1 };
    });
  };
  if (o.paged) return ring(o.page === 1 && rest.length ? rest : first, o.inner, 0, true);
  return [...ring(first, o.inner, 0, true), ...ring(rest, o.outer, Math.PI / AI_RING_INNER, false)];
}

/** The tile a pointer is aimed at: the slice it is on, where it is from the
 *  centre (dx, dy) — or, up to `past` px beyond the outermost ring, the slice
 *  it points at. Null on the centre, between the rings' edges, or further
 *  out, where letting go picks nothing. */
export function ringAim(spots: readonly RingSpot[], dx: number, dy: number, past: number): number | null {
  const r = Math.hypot(dx, dy);
  const a = Math.atan2(dy, dx);
  const edge = Math.max(0, ...spots.map((s) => s.r1));
  const i = spots.findIndex((s) => {
    if (r < s.r0 || r > (s.r1 === edge ? s.r1 + past : s.r1)) return false;
    const half = (s.a1 - s.a0) / 2;
    // how far round from the slice's middle, brought into -π … π
    const off = Math.atan2(Math.sin(a - s.a0 - half), Math.cos(a - s.a0 - half));
    return Math.abs(off) <= half;
  });
  return i < 0 ? null : i;
}

const point = (r: number, a: number) => `${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r).toFixed(1)}`;
const wholeRing = (w: { a0: number; a1: number }) => w.a1 - w.a0 >= 2 * Math.PI - 1e-6;
/** A full circle of this radius, drawn clockwise (or the other way round). */
const circle = (r: number, sweep: 0 | 1) => `M0 ${-r}A${r} ${r} 0 1 ${sweep} 0 ${r}A${r} ${r} 0 1 ${sweep} 0 ${-r}Z`;
/** An arc of this radius along a slice, `gap` px short at each end — clockwise from its
 *  start (`sweep` 1) or back from its end: where it starts, and the arc to where it ends. */
function arc(w: { a0: number; a1: number }, r: number, gap: number, sweep: 0 | 1): { from: string; to: string } {
  const g = gap / (2 * r);
  const [a, b] = sweep ? [w.a0 + g, w.a1 - g] : [w.a1 - g, w.a0 + g];
  return { from: point(r, a), to: `A${r} ${r} 0 ${Math.abs(b - a) > Math.PI ? 1 : 0} ${sweep} ${point(r, b)}` };
}

/** A slice's outline as an SVG path about the ring's centre, `gap` px left
 *  between it and its neighbours; a tile alone on its ring is the whole band. */
export function ringSlicePath(w: { a0: number; a1: number; r0: number; r1: number }, gap = 0): string {
  if (wholeRing(w)) return circle(w.r1, 1) + circle(w.r0, 0);
  const out = arc(w, w.r1, gap, 1);
  const back = arc(w, w.r0, gap, 0);
  return `M${out.from}${out.to}L${back.from}${back.to}Z`;
}

/** The arc along a slice at radius `r` — its coloured rim. */
export function ringArcPath(w: { a0: number; a1: number }, r: number, gap = 0): string {
  if (wholeRing(w)) return circle(r, 1);
  const rim = arc(w, r, gap, 1);
  return `M${rim.from}${rim.to}`;
}

/** The ring's centre: where it was opened, moved in so the whole ring (its
 *  reach from the centre) stays on the screen. */
export function ringCentre(at: { x: number; y: number }, view: { w: number; h: number }, reach: number): { x: number; y: number } {
  const clamp = (v: number, max: number) => (max < 2 * reach ? max / 2 : Math.min(Math.max(v, reach), max - reach));
  return { x: clamp(at.x, view.w), y: clamp(at.y, view.h) };
}
