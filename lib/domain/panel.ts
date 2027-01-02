// What opens in the side panel (ADR 0145, #1349): an address of the application is one kind of thing, or a page of its own.
// The panel shows the thing beside the page it was pressed on, and enlarging it goes to this very address. Pure.

export const PANEL_KINDS = ["order", "station", "type", "rows", "figure", "machine"] as const;
export type PanelKind = (typeof PANEL_KINDS)[number];
/** The word of a page's address that holds what is open beside it: the address the press would have gone to. */
export const LOOK = "look";
export interface Thing { kind: PanelKind; /** The same thing has the same key, whatever day or view its address names. */ key: string }

/** Only an address of the application itself, never another site's. */
const read = (href: string): URL | null => {
  if (!/^\/(?![/\\])/.test(href)) return null;
  try { return new URL(href, "http://app"); } catch { return null; }
};
/** What narrows the recorded rows to a figure's own. */
const NARROWS = ["q", "output", "stage", "cell", "kind", "paper"] as const;

/** The thing an address leads to, or null: a page, a list or a tool, which opens as a page. */
export function thingOf(href: string): Thing | null {
  const u = read(href);
  if (!u) return null;
  const q = u.searchParams, of = (k: string) => (q.get(k) ?? "").trim(), key = (...xs: string[]) => xs.join("|").toUpperCase();
  if ((u.pathname === "/trace" && (!of("as") || of("as") === "tree") && of("show") !== "map") || u.pathname === "/orders/find") {
    const name = of("mo") || of("bom");
    return name ? { kind: "order", key: key("order", of("mo") ? "mo" : "bom", name) } : null;
  }
  if (u.pathname === "/orders") {
    if (of("view") === "station" && of("at")) return { kind: "station", key: key("station", of("line") || "TR", of("at")) };
    if (!of("view") && of("type").includes("|")) return { kind: "type", key: key("type", of("type")) };
    return null;
  }
  if (u.pathname === "/records") {
    const at = NARROWS.filter((k) => of(k));
    return (!of("view") || of("view") === "rows") && at.length ? { kind: "rows", key: key("rows", ...["day", "from", "to", "shift", "lineOf", ...at].map((k) => `${k}=${of(k)}`)) } : null;
  }
  if (/^\/reports\/[a-z0-9-]+$/.test(u.pathname) && (of("fig") || of("mc"))) return { kind: "figure", key: key("figure", of("fig") || of("mc"), of("mPart"), of("mStage"), of("shift"), of("from"), of("to"), of("day")) };
  if (u.pathname === "/today" && of("open").startsWith("m:")) return { kind: "machine", key: key("machine", of("open").slice(2)) };
  return null;
}

/** What a press on `to` opens beside the page `here`; null = it goes to its page: it is one, or the page on screen is
 *  itself where that thing stands. */
export function besideOf(here: string, to: string): Thing | null {
  const t = thingOf(to), at = read(here);
  if (!t || !at) return null;
  if (thingOf(here)?.key === t.key) return null;
  const path = at.pathname, view = at.searchParams.get("view") ?? "";
  if (t.kind === "station" && path === "/orders" && view === "station") return null;
  if (t.kind === "type" && path === "/orders" && !view) return null;
  if (t.kind === "rows" && path === "/records") return null;
  if (t.kind === "machine" && path === "/today" && view === "machines") return null;
  return t;
}

/** The thing open beside a page, off the page's own address. An address typed by hand that names no such thing is none. */
export function lookOf(search: string): { href: string; thing: Thing } | null {
  const href = new URLSearchParams(search).get(LOOK), thing = href ? thingOf(href) : null;
  return href && thing ? { href, thing } : null;
}

/** A page's address with a thing open beside it, or with none. */
export function withLook(path: string, search: string, href: string | null): string {
  const q = new URLSearchParams(search);
  if (href) q.set(LOOK, bare(href)); else q.delete(LOOK);
  return `${path}${q.size ? `?${q}` : ""}`;
}
/** An address with nothing open beside it. */
export function bare(href: string): string {
  const u = read(href);
  if (!u?.searchParams.has(LOOK)) return href;
  u.searchParams.delete(LOOK);
  return `${u.pathname}${u.search}${u.hash}`;
}

/** The address of a thing on the page's own day where it names none: the panel follows the day on screen, and its full
 *  page opens on the same one. */
export function onDayOf(href: string, search: string): string {
  const u = read(href), here = new URLSearchParams(search);
  if (!u) return href;
  if (["day", "from", "to"].some((k) => u.searchParams.get(k))) return href;
  for (const k of ["day", "shift"]) { const v = here.get(k); if (v && !u.searchParams.has(k)) u.searchParams.set(k, v); }
  return `${u.pathname}${u.search}${u.hash}`;
}

/** The address the page keeps for a thing: without the day where it is the page's own, so the panel follows the page when
 *  its day is changed. A figure and recorded rows are of the day they name. */
export function keptHref(href: string, search: string): string {
  const u = read(href), here = new URLSearchParams(search), kind = thingOf(href)?.kind;
  if (!u || kind === "figure" || kind === "rows" || (u.searchParams.get("day") ?? "") !== (here.get("day") ?? "") || (u.searchParams.get("shift") ?? here.get("shift")) !== here.get("shift")) return href;
  for (const k of ["day", "shift"]) u.searchParams.delete(k);
  return `${u.pathname}${u.search}${u.hash}`;
}
/** An order's own page, for the link that searches Orders for it. */
export const homeOf = (href: string): string => (href.startsWith("/orders/find?") && thingOf(href) ? href.replace("/orders/find?", "/trace?") : href);

/** The things of a list the arrows go over: the same kind, each once, in the list's order. */
export function stepsOf(hrefs: readonly string[], now: Thing): { key: string; href: string }[] {
  const seen = new Set<string>();
  return hrefs.flatMap((href) => { const t = thingOf(href); return t?.kind === now.kind && !seen.has(t.key) && seen.add(t.key) ? [{ key: t.key, href }] : []; });
}
