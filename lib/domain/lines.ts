// The plant builds three things that never mix (ADR 0026): distribution
// TRANSFORMERS — the tanks, covers, core frames and cable boxes every screen
// was built around — LV PANELS (USS / PSS) and METER BOXES (DMB / SMB), each
// planned from its own monthly file. They share the app's tabs but not its
// rows: an order belongs to one line, and a screen whose rows depend on it
// shows one line at a time, with a switch of its own in its page head. The
// panels and the boxes share one attendance paper and one roster.
//
// The line on screen is part of the page's ADDRESS (`?line=LV`), never a
// setting hidden somewhere else: a link, a bookmark or a server action sent
// from the page all carry it. With none in the address, the screen opens on
// the person's own line (defaultLineOf in lib/domain/permissions.ts).
//
// The line is a fact about the ORDER, stamped when its plan is imported. It
// is never inferred from the order's shape, so an LV order with a BOM that
// happens to look like a transformer's still stays where it was planned.

export const PRODUCT_LINES = ["TR", "LV", "MB"] as const;
export type ProductLine = (typeof PRODUCT_LINES)[number];
/** The two lines built from the engine's box plans (LV, MB): one table, one trace and one shared attendance paper
 *  (ADR 0026), each line its own plan's orders. */
export type BoxLine = Exclude<ProductLine, "TR">;
export const isBoxLine = (l: ProductLine): l is BoxLine => l !== "TR";

export const DEFAULT_LINE: ProductLine = "TR";

export const LINE_LABEL: Record<ProductLine, string> = {
  TR: "Transformers",
  LV: "LV Panels",
  MB: "Meter Boxes",
};
/** A line's name inside a sentence: "the LV panels". */
export const LINE_WORD: Record<ProductLine, string> = { TR: "transformers", LV: "LV panels", MB: "meter boxes" };
/** One unit of a line, in a sentence: "an LV panel order". */
export const LINE_UNIT: Record<ProductLine, string> = { TR: "transformer", LV: "LV panel", MB: "meter box" };

export function isProductLine(x: unknown): x is ProductLine {
  return typeof x === "string" && (PRODUCT_LINES as readonly string[]).includes(x);
}

/** Read a line off whatever a form or a URL carried — anything that is not a
 *  known line is the default, never an error: a screen has to land somewhere. */
export function resolveLine(raw: unknown): ProductLine {
  return lineParam(raw) ?? DEFAULT_LINE;
}

/** A browser-storage key of one line's own, so the other line's choices never apply. */
export function lineKey(line: ProductLine, key: string): string {
  return `${line}:${key}`;
}

/** The address parameter that names the line on screen. */
export const LINE_PARAM = "line";
/** The request header the proxy copies that parameter into, so a loader deep
 *  inside a page or a server action can read it (lib/server/line.ts). */
export const LINE_HEADER = "x-atc-line";

/** The line an address names, or null when it names none (or nonsense). */
export function lineParam(raw: unknown): ProductLine | null {
  const v = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  return isProductLine(v) ? v : null;
}

/** `href` showing `line`: the address with its line parameter set, the rest
 *  of its query and its #fragment kept. */
export function hrefWithLine(href: string, line: ProductLine): string {
  const hash = href.indexOf("#");
  const frag = hash >= 0 ? href.slice(hash) : "";
  const base = hash >= 0 ? href.slice(0, hash) : href;
  const q = base.indexOf("?");
  const path = q >= 0 ? base.slice(0, q) : base;
  const params = new URLSearchParams(q >= 0 ? base.slice(q + 1) : "");
  params.set(LINE_PARAM, line);
  return `${path}?${params}${frag}`;
}

/** Where the line switch goes for `line` from the page at `path`: that page on
 *  the other line, fresh, but the Plan Tracker keeps its Weekly view (both
 *  lines have one; audit UI-1). */
export function lineSwitchHref(path: string, line: ProductLine, view: string | null): string {
  return hrefWithLine(path === "/tracker" && view === "weekly" ? `${path}?view=weekly` : path, line);
}

/** The line the material sheet belongs to: the transformers'. The LV panels
 *  consume as their BOM says and keep no material sheet — the Material tab,
 *  its dashboard and the trace read this line only. */
export const MATERIAL_LINE = "TR" satisfies ProductLine;

/** The screens that belong to one line and always show it, whatever the
 *  address asks (proxy.ts hands them their own). A line named on one of them
 *  is the screen's own, not a choice to carry on to the next. */
export const PINNED_LINE = {
  "/material": MATERIAL_LINE,
} as const satisfies Record<string, ProductLine>;

/** The line a screen is pinned to, or null for one that shows either. */
export function pinnedLine(path: string): ProductLine | null {
  return (PINNED_LINE as Record<string, ProductLine>)[path] ?? null;
}

/** Where an old Plan Tracker link that picked a box plan with `family` (before ADR 0026 made the meter boxes a line)
 *  goes now: `family=MB` is the meter boxes' line, any other family the panels' line (the filter was the panels'
 *  sheet's only); the rest of the address kept. */
export function trackerFamilyHref(sp: Readonly<Record<string, string | string[] | undefined>>): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    const one = Array.isArray(v) ? v[0] : v;
    if (one !== undefined && k !== "family") params.set(k, one);
  }
  const fam = Array.isArray(sp.family) ? sp.family[0] : sp.family;
  params.set(LINE_PARAM, String(fam ?? "").toUpperCase() === "MB" ? "MB" : "LV");
  return `/tracker?${params}`;
}

/** The plant's two shops: the transformers' and the box shop, which makes the LV panels AND the meter boxes on one
 *  punching, bending and painting floor (ADR 0026). Attendance (one paper, one roster), capacity items and machines
 *  are kept per shop; the box shop is stamped "LV". */
export const SHOP_LINES = ["TR", "LV"] as const;
export type ShopLine = (typeof SHOP_LINES)[number];
export const SHOP_LABEL: Record<ShopLine, string> = { TR: "Transformers", LV: "LV panels & meter boxes" };
export const shopOf = (line: ProductLine): ShopLine => (line === "TR" ? "TR" : "LV");
export const isShopLine = (x: unknown): x is ShopLine => typeof x === "string" && (SHOP_LINES as readonly string[]).includes(x);

/** The line whose screens show an engine row (its line cell: TX, USS, PSS, LV, MB): TX on the transformers', MB on the
 *  meter boxes' (ADR 0026), the rest on the LV panels'; null for a blank cell. */
export function screenLineOf(engineLine: unknown): ProductLine | null {
  const l = typeof engineLine === "string" ? engineLine.trim().toUpperCase() : "";
  return !l ? null : l === "TX" ? "TR" : l === "MB" ? "MB" : "LV";
}
