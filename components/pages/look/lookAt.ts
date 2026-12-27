import type { LookAsk } from "@/lib/domain/look";
import { isProductLine, type ProductLine } from "@/lib/domain/lines";

// Which thing of the page stands under the hand (#1355), read off what the page draws anyway: a link to an order, a row
// with one order in it, a recorded row, a machine, a line's plan, a type of it, a department of the day.

export interface LookAt { ask: LookAsk; /** What it is called, until it is read. */ name: string; /** The thing itself is a link. */ link: boolean }

/** The views of Records that list recorded rows. */
const RECORDED = new Set(["", "rows", "look", "papers"]);
const wordsOf = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const lineIn = (x: string | null): ProductLine | null => (x && isProductLine(x) ? x : null);

/** What a link of the app opens; null for one with no look. `here` = the page's own address, for its day. */
export function lookOfLink(href: string, here: URL): LookAsk | null {
  const to = new URL(href, here), q = to.searchParams, day = q.get("day") ?? here.searchParams.get("day") ?? "";
  if (to.origin !== here.origin) return null;
  if (to.pathname === "/trace") {
    const mo = q.get("mo")?.trim(), bom = q.get("bom")?.trim(), line = lineIn(q.get("line"));
    return mo ? { kind: "order", id: mo, line, day } : bom ? { kind: "bom", id: bom, line, day } : null;
  }
  const [line, ...kind] = to.pathname === "/orders" ? (q.get("type") ?? "").split("|") : [""];
  return lineIn(line) && kind.length ? { kind: "type", id: kind.join("|"), line: lineIn(line), day } : null;
}

/** The one order a row is of; null when it names none, or several. */
function orderIn(row: Element, here: URL): LookAsk | null {
  const all = new Map([...row.querySelectorAll<HTMLAnchorElement>("a[href*='/trace?']")].flatMap((a) => { const ask = lookOfLink(a.href, here); return ask?.kind === "order" ? [[ask.id.toUpperCase(), ask] as const] : []; }));
  return all.size === 1 ? [...all.values()][0] : null;
}

/** The look of an element, asked from the inside out: a link, a cell of a row or a card. */
export function lookAt(el: Element, here: URL): LookAt | null {
  if (el instanceof HTMLAnchorElement) {
    const ask = lookOfLink(el.href, here);
    return ask && { ask, name: ask.kind === "type" ? wordsOf(el) : ask.id, link: true };
  }
  const day = here.searchParams.get("day") ?? "", plan = el instanceof HTMLElement ? lineIn(el.dataset.lookLine ?? null) : null;
  if (plan) return { ask: { kind: "line", id: plan, line: plan, day }, name: wordsOf(el.querySelector("h2,h3,b")), link: false };
  const row = el.closest<HTMLElement>("[data-key]");
  if (!row || !(el instanceof HTMLElement) || !el.dataset.column) return null;
  const key = row.dataset.key ?? "", first = () => wordsOf(row.querySelector("[data-column] b, [data-column] a") ?? row.querySelector("[data-column]")), at = (ask: LookAsk): LookAt => ({ ask, name: first() || ask.id, link: false });
  const view = here.searchParams.get("view") ?? "";
  // the recorded rows: Records' lists of them, and those behind the work outside the orders
  if (/^\d+$/.test(key) && (here.pathname === "/records" ? RECORDED.has(view) : here.pathname === "/today" && view === "outside")) return at({ kind: "row", id: key, day });
  if (here.pathname === "/today") {
    if (key.startsWith("m:")) return at({ kind: "machine", id: key.slice(2), day });
    const line = lineIn(el.dataset.column);
    if (line && key === "finished") return at({ kind: "line", id: line, line, day });
    // a department with no work that day has nothing behind it
    const shift = here.searchParams.get("shift");
    if (line) return /[\p{L}\d]/u.test(wordsOf(el)) ? at({ kind: "dept", id: key, line, day, ...(shift === "day" || shift === "night" ? { shift } : {}) }) : null;
  }
  const named = (column: string) => wordsOf(row.querySelector(`[data-column="${column}"] b`));
  if (here.pathname === "/records" && view === "stops") { const id = named("machine"); return id ? at({ kind: "machine", id, day }) : null; }
  if (here.pathname === "/orders" && view === "delays") { const id = named("mo"); return id ? at({ kind: "order", id, line: null, day }) : null; }
  if (here.pathname === "/plans" && view === "all" && lineIn(key.split("|")[0])) return at({ kind: "plan", id: key, day });
  // a report's table says itself what its figures are made of; its links still open theirs
  if (here.pathname.startsWith("/reports")) return null;
  const order = orderIn(row, here);
  if (order) return at(order);
  const kind = [...row.querySelectorAll<HTMLAnchorElement>("a[href*='/orders?']")].map((a) => lookOfLink(a.href, here)).find((x) => x?.kind === "type");
  return kind ? at(kind) : null;
}
