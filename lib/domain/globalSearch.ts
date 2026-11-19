// The search that opens from anywhere (Ctrl+K, components/GlobalSearch.tsx):
// the pages a person may open, the orders of the registry and their codes,
// found by a few letters. Pure — the registry is read in lib/server/globalSearch.ts.

import { traceHref, trackerHref } from "./links";
import { MATERIAL_LINE, hrefWithLine, type ProductLine } from "./lines";

/** The event that opens the search from somewhere else on the page (the AI
 *  ring's Search tile): dispatched on `window`, heard by the search itself. */
export const OPEN_SEARCH_EVENT = "app:open-search";

/** Fewer letters than this find too much to be a search. */
export const SEARCH_MIN = 2;

/** An order of the registry, as the search reads it. */
export interface SearchOrder {
  mo: string;
  bom: string;
  soi: string | null;
  customer: string | null;
  status: string;
  line: string;
}

/** How many orders of one line carry a code, in one status. */
export interface SearchCode {
  bom: string;
  line: string;
  status: string;
  count: number;
}

/** A material code, as the search reads it: the store's count carries it
 *  (`stock`), and so many material entries took it (`entries`). */
export interface SearchMaterial {
  code: string;
  name: string;
  stock: boolean;
  entries: number;
}

/** The screens a result may open on, as this account sees them: the Plan
 *  Tracker of each line, the Material tab's entries, the store's count. */
export interface SearchAccess {
  tracker?: readonly ProductLine[];
  material?: boolean;
  physical?: boolean;
}

/** A page of the app the person may open. */
export interface SearchPage {
  href: string;
  label: string;
  /** Where it sits in the bar ("Plan Tracker", "Admin") — said beside its name. */
  group?: string;
}

/** Where a result opens: a page as it is, or a screen already searched for it. */
export type SearchDest = "page" | "tracker" | "trace" | "material" | "physical";

export const DEST_LABEL: Record<SearchDest, string> = {
  page: "Page",
  tracker: "Plan Tracker",
  trace: "Trace",
  material: "Material",
  physical: "Physical Material",
};

export interface SearchTarget {
  to: SearchDest;
  href: string;
  /** The Plan Tracker keeps its filters in the browser, not in its address:
   *  the search to set on that line's sheet before it opens (the closed
   *  orders too when what is looked for may be closed). */
  find?: { line: ProductLine; text: string; closed: boolean };
}

/** One line of the results: where Enter takes it, and the other screens it can open on. */
export interface SearchHit extends SearchTarget {
  kind: "page" | "bom" | "order" | "material";
  key: string;
  title: string;
  /** What else tells it apart: an order's code, SOI and customer; a code's orders; a material's name. */
  sub: string;
  also: SearchTarget[];
}

const norm = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();

/** How well a value answers the text: 0 the same, 1 starts with it, 2 holds it, 3 not at all. */
function fit(value: string | null | undefined, q: string): number {
  const v = norm(value);
  return !v || !q ? 3 : v === q ? 0 : v.startsWith(q) ? 1 : v.includes(q) ? 2 : 3;
}

const lineOf = (line: string): ProductLine => (line === "LV" ? "LV" : "TR");

/** The orders that answer the text, best first: the closest match on MO, SOI,
 *  BOM or customer, open orders before closed ones, then by MO. */
export function rankOrders(orders: readonly SearchOrder[], text: string, limit = 8): SearchOrder[] {
  const q = norm(text);
  if (q.length < SEARCH_MIN) return [];
  return orders
    .map((o) => ({ o, s: Math.min(fit(o.mo, q), fit(o.soi, q), fit(o.bom, q), fit(o.customer, q)) }))
    .filter((x) => x.s < 3)
    .sort((a, b) => a.s - b.s || Number(a.o.status === "closed") - Number(b.o.status === "closed") || a.o.mo.localeCompare(b.o.mo))
    .slice(0, limit)
    .map((x) => x.o);
}

/** The codes (BOM) that answer the text, each once per line, with how many
 *  orders carry it and how many of them are open — the closest match first. */
export function matchBoms(codes: readonly SearchCode[], text: string, limit = 4): { bom: string; line: ProductLine; orders: number; open: number }[] {
  const q = norm(text);
  if (q.length < SEARCH_MIN) return [];
  const found = new Map<string, { bom: string; line: ProductLine; orders: number; open: number; s: number }>();
  for (const c of codes) {
    const s = fit(c.bom, q);
    if (s === 3) continue;
    const line = lineOf(c.line);
    const key = `${line}|${norm(c.bom)}`;
    const at = found.get(key) ?? { bom: c.bom.trim(), line, orders: 0, open: 0, s };
    at.orders += c.count;
    if (c.status !== "closed") at.open += c.count;
    found.set(key, at);
  }
  return [...found.values()]
    .sort((a, b) => a.s - b.s || b.open - a.open || a.bom.localeCompare(b.bom))
    .slice(0, limit)
    .map(({ bom, line, orders: n, open }) => ({ bom, line, orders: n, open }));
}

/** The pages whose name (or place in the bar) holds every word typed, a name
 *  that starts with the text first. Each address once. */
export function matchPages(pages: readonly SearchPage[], text: string, limit = 6): SearchPage[] {
  const words = norm(text).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const seen = new Set<string>();
  return pages
    .filter((p) => {
      const hay = norm(`${p.label} ${p.group ?? ""}`);
      if (!words.every((w) => hay.includes(w)) || seen.has(p.href)) return false;
      seen.add(p.href);
      return true;
    })
    .map((p, i) => ({ p, i, s: norm(p.label).startsWith(words[0]) ? 0 : 1 }))
    .sort((a, b) => a.s - b.s || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.p);
}

/** The materials that answer the text — on the code first, then on the name
 *  (every word of it) — the ones the store counts or the entries took most first. */
export function matchMaterials(materials: readonly SearchMaterial[], text: string, limit = 6): SearchMaterial[] {
  const q = norm(text);
  if (q.length < SEARCH_MIN) return [];
  const words = q.split(/\s+/).filter(Boolean);
  const found = new Map<string, { m: SearchMaterial; s: number }>();
  for (const m of materials) {
    const name = norm(m.name);
    const s = Math.min(fit(m.code, q), words.every((w) => name.includes(w)) ? (name.startsWith(q) ? 1 : 2) : 3);
    if (s === 3) continue;
    const key = norm(m.code);
    const at = found.get(key);
    // a code read twice (another name on an older entry) is one material
    if (at) at.m = { ...at.m, name: at.m.name || m.name.trim(), stock: at.m.stock || m.stock, entries: at.m.entries + m.entries };
    else found.set(key, { m: { ...m, code: m.code.trim(), name: m.name.trim() }, s });
    if (at && s < at.s) at.s = s;
  }
  return [...found.values()]
    .sort((a, b) => a.s - b.s || b.m.entries - a.m.entries || a.m.code.localeCompare(b.m.code))
    .slice(0, limit)
    .map((x) => x.m);
}

const LINE_WORD: Record<ProductLine, string> = { TR: "Transformers", LV: "LV Panels" };

/** The Material tab's entries, searched. */
export const materialLogHref = (text: string) => hrefWithLine(`/material?q=${encodeURIComponent(text)}`, MATERIAL_LINE);
/** The store's count, searched. */
export const physicalHref = (text: string) => `/physical?q=${encodeURIComponent(text)}`;

/** The first of the targets is where Enter goes; the rest are offered beside it. */
function hit(kind: SearchHit["kind"], key: string, title: string, sub: string, targets: (SearchTarget | false)[]): SearchHit {
  const [first, ...also] = targets.filter((t): t is SearchTarget => !!t);
  return { kind, key, title, sub, ...first, also };
}

/** The results as the list draws them: pages, then codes, then orders, then
 *  materials. An order or a code opens on its line's Plan Tracker, searched
 *  for it — the trace when this account does not see that tracker — and a
 *  material on the Material tab's entries that took it, or the store's count. */
export function searchHits(
  pages: readonly SearchPage[], orders: readonly SearchOrder[], codes: readonly SearchCode[], text: string,
  materials: readonly SearchMaterial[] = [], can: SearchAccess = {},
): SearchHit[] {
  const hits: SearchHit[] = matchPages(pages, text).map((p) => ({ kind: "page", key: `page|${p.href}`, to: "page", href: p.href, title: p.label, sub: p.group ?? "", also: [] }));
  const tracker = (line: ProductLine, find: string, closed: boolean): SearchTarget | false =>
    !!can.tracker?.includes(line) && { to: "tracker", href: trackerHref(0, "monthly", line), find: { line, text: find, closed } };
  // the Material tab is the transformers' own
  const material = (line: ProductLine, find: string): SearchTarget | false =>
    !!can.material && line === MATERIAL_LINE && { to: "material", href: materialLogHref(find) };
  for (const b of matchBoms(codes, text)) {
    hits.push(hit(
      "bom", `bom|${b.line}|${b.bom}`, b.bom,
      `${LINE_WORD[b.line]} · ${b.orders} order${b.orders === 1 ? "" : "s"}${b.open < b.orders ? ` · ${b.open} open` : ""}`,
      // the open orders of the code; the closed ones only when none is open
      [tracker(b.line, b.bom, b.open === 0), { to: "trace", href: traceHref({ bom: b.bom, line: b.line }) }, material(b.line, b.bom)],
    ));
  }
  for (const o of rankOrders(orders, text)) {
    const line = lineOf(o.line);
    hits.push(hit(
      "order", `order|${o.mo}`, o.mo,
      [o.bom, o.soi, o.customer, o.status === "closed" ? "closed" : ""].map((v) => (v ?? "").trim()).filter(Boolean).join(" · "),
      [tracker(line, o.mo, o.status === "closed"), { to: "trace", href: traceHref({ mo: o.mo }) }, material(line, o.mo)],
    ));
  }
  for (const m of matchMaterials(materials, text)) {
    const targets = [
      !!can.material && m.entries > 0 && ({ to: "material", href: materialLogHref(m.code) } as const),
      !!can.physical && m.stock && ({ to: "physical", href: physicalHref(m.code) } as const),
    ];
    if (!targets.some(Boolean)) continue;
    hits.push(hit(
      "material", `material|${norm(m.code)}`, m.code,
      [m.name, m.entries > 0 && can.material ? `${m.entries} entr${m.entries === 1 ? "y" : "ies"}` : "", m.stock && can.physical ? "in the store's count" : ""].filter(Boolean).join(" · "),
      targets,
    ));
  }
  return hits;
}

/** How many results the search remembers to offer again when it opens empty. */
export const RECENT_MAX = 6;

/** The remembered results with one more opened: the newest first, each once. */
export function withRecent(recent: readonly SearchHit[], opened: SearchHit): SearchHit[] {
  return [opened, ...recent.filter((h) => h.key !== opened.key)].slice(0, RECENT_MAX);
}

/** What the browser kept of the remembered results, read back: anything that
 *  is not a result with an in-app address is dropped. */
export function readRecent(raw: string | null): SearchHit[] {
  let rows: unknown;
  try { rows = JSON.parse(raw ?? "[]"); } catch { return []; }
  if (!Array.isArray(rows)) return [];
  const inApp = (t: unknown): t is SearchTarget => {
    const x = t as SearchTarget | null;
    return !!x && typeof x.href === "string" && /^\/(?!\/)/.test(x.href) && typeof x.to === "string" && Object.hasOwn(DEST_LABEL, x.to)
      && (x.find === undefined || (!!x.find && typeof x.find.text === "string" && (x.find.line === "TR" || x.find.line === "LV") && typeof x.find.closed === "boolean"));
  };
  const isHit = (v: unknown): v is SearchHit => {
    const h = v as SearchHit;
    return inApp(v) && typeof h.key === "string" && typeof h.title === "string" && typeof h.sub === "string"
      && ["page", "bom", "order", "material"].includes(h.kind) && Array.isArray(h.also) && h.also.every(inApp);
  };
  return rows.filter(isHit).slice(0, RECENT_MAX);
}
