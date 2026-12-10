// The plant builds two things that never mix: distribution TRANSFORMERS — the
// tanks, covers, core frames and cable boxes every screen was built around —
// and LV PANELS, the low-voltage substations (LSS / USS) planned from their
// own monthly sheet. They share the app's tabs but not its rows: an order
// belongs to one line, and a screen whose rows depend on it shows one line at
// a time, with a switch of its own in its page head.
//
// The line on screen is part of the page's ADDRESS (`?line=LV`), never a
// setting hidden somewhere else: a link, a bookmark or a server action sent
// from the page all carry it. With none in the address, the screen opens on
// the person's own line (defaultLineOf in lib/domain/permissions.ts).
//
// The line is a fact about the ORDER, stamped when its plan is imported. It
// is never inferred from the order's shape, so an LV order with a BOM that
// happens to look like a transformer's still stays where it was planned.

export const PRODUCT_LINES = ["TR", "LV"] as const;
export type ProductLine = (typeof PRODUCT_LINES)[number];

export const DEFAULT_LINE: ProductLine = "TR";

export const LINE_LABEL: Record<ProductLine, string> = {
  TR: "Transformers",
  LV: "LV Panels",
};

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

/** The line whose screens show an engine row (its line cell: TX, USS, PSS, LV, MB): TX on the transformers', the rest on
 *  the LV panels' (the meter boxes show under LV until the three-lines screens, #252); null for a blank cell. */
export function screenLineOf(engineLine: unknown): ProductLine | null {
  const l = typeof engineLine === "string" ? engineLine.trim().toUpperCase() : "";
  return !l ? null : l === "TX" ? "TR" : "LV";
}
