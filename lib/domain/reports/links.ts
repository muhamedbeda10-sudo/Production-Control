// Where a report's figure leads (ADR 0107, #802): one of the app's screens by a fixed name, with only that screen's own
// address parameters, or a page of a report (a drill). Every parameter is a text whose slots the row and the report's
// filters fill (template.ts); an empty one stays (the filter named as off). A definition never holds an address of its own, so a link stays
// inside the app and keeps working when a screen's path moves (it moves here once).

import { fillRaw, type Ctx, type Row } from "./template";
import type { LinkSpec } from "./spec";

interface Target { path: string; params: readonly string[]; about: string; /** What its address always names, unless the link names it. */ fixed?: Readonly<Record<string, string>> }

/** The screens a report may link to, with the address parameters each reads. */
export const LINK_TARGETS = {
  log: { path: "/records", params: ["day", "from", "to", "output", "shift", "lineOf", "kind", "q"], about: "Records: a day's or a period's recorded rows (output = stage, kind=extra = extra work, lineOf = TR/LV/MB; the attendance is the target shifts)" },
  machines: { path: "/records", params: ["day", "from", "to", "q"], about: "Records: a day's or a period's rows" },
  mtr: { path: "/orders", fixed: { view: "handover", step: "mtr" }, params: ["from", "to", "q"], about: "Orders, the handover: the MTR's own rows" },
  quality: { path: "/reports/checks", params: [], about: "Report: every data check" },
  shifts: { path: "/records", params: ["day", "view"], fixed: { view: "attendance" }, about: "Records: the attendance (view empty) or the machine stops (view=downtime)" },
  tracker: { path: "/orders", params: ["line", "month", "status", "stage", "closed", "view", "q"], about: "Orders: line, plan month (its name), status (all, closed, delayed = the late ones, missing = no parts map); view=weekly opens the weekly plan" },
  trace: { path: "/trace", params: ["mo", "bom", "line"], about: "The page of an MO or a BoM" },
  order: { path: "/orders/find", params: ["mo", "bom", "soi", "line"], about: "An MO, BoM or SOI on its line's Orders" },
  row: { path: "", params: ["field"], about: "The address a source's row carries itself (Data quality's fix link), in its field named" },
  report: { path: "/reports", params: ["slug", "page", "hash"], about: "A report (slug; page = its page id, a row's field too: an empty one = no link; hash = a block id) with the report's filters (day, from, to, shift, month, line) and a table's filter words. A link to a page of the same report leads inside its Excel file too (to the rows its filter words pick)" },
} as const satisfies Record<string, Target>;
export type LinkTarget = keyof typeof LINK_TARGETS;
export const isLinkTarget = (t: string): t is LinkTarget => t in LINK_TARGETS;

/** A report link's own parameters beside the filters: a table filter's word or the search. */
export const REPORT_PARAM_RE = /^[a-z][A-Za-z0-9]{0,23}$/;

/** A link's parameters the target does not take (the checker's). */
export function badParams(link: LinkSpec): string[] {
  if (!isLinkTarget(link.screen)) return [];
  const own: readonly string[] = LINK_TARGETS[link.screen].params;
  return Object.keys(link).filter((k) => k !== "screen" && !own.includes(k) && !(link.screen === "report" && REPORT_PARAM_RE.test(k)));
}

/** The address a link leads to for one row, or null (an unknown target, or a report link with no report). */
export function hrefOf(link: LinkSpec | undefined, row: Row, ctx: Ctx): string | null {
  if (!link || !isLinkTarget(link.screen)) return null;
  if (link.screen === "row") {
    const own = row[link.field ?? ""];
    return typeof own === "string" && /^\/(?![/\\])/.test(own) ? own : null;
  }
  if (link.screen === "report" && !link.slug && link.page && ctx.pages) {
    // a page the screen leaves out (it is the Excel file's): the app's own screen of that name (the MTR's rows searched for
    // the component the figure is of), else no link
    const page = fillRaw(link.page, row, ctx);
    if (page && !ctx.pages.split(" ").includes(page)) return isLinkTarget(page) && page !== "report" && page !== "row" ? hrefOf({ screen: page, ...Object.fromEntries(LINK_TARGETS[page].params.flatMap((k) => { const v = link[k] ?? (page === "mtr" && k === "q" ? link.mPart : undefined); return v ? [[k, v]] : []; })) }, row, ctx) : null;
  }
  const target: Target = LINK_TARGETS[link.screen];
  const qs = new URLSearchParams(target.fixed);
  let path = target.path, hash = "";
  for (const [k, t] of Object.entries(link)) {
    if (k === "screen" || typeof t !== "string") continue;
    const v = fillRaw(t, row, ctx);
    if (link.screen === "report" && k === "page" && !v) return null; // a drill whose row names no page leads nowhere
    if (link.screen === "report" && (k === "slug" || k === "hash")) {
      if (k === "slug") { if (!/^[a-z0-9-]+$/.test(v)) return null; path = `/reports/${v}`; }
      else if (/^[A-Za-z0-9-]+$/.test(v)) hash = `#${v}`;
      continue;
    }
    if (!v && target.fixed?.[k]) continue;
    qs.set(k, v); // an empty one too: the address names the filter as off, so a saved one does not narrow it
  }
  if (link.screen === "report" && path === "/reports") path = ctx.slug ? `/reports/${ctx.slug}` : path;
  if (link.screen === "tracker") path = ordersAddress(qs);
  const q = qs.toString();
  return `${path}${q ? `?${q}` : ""}${hash}`;
}

/** The definitions name the orders' looks as the Plan Tracker did; the Orders page has its own words for them (ADR 0130). */
function ordersAddress(qs: URLSearchParams): string {
  const status = qs.get("status"), weekly = qs.get("view") === "weekly";
  qs.delete("view"); qs.delete("stage");
  if (status === "delayed") { qs.delete("status"); qs.set("late", "1"); }
  if (status === "missing") { qs.delete("status"); qs.set("nomap", "1"); }
  return weekly ? "/orders/weekly" : "/orders";
}

/** A cross-filter (#832): the report as it stands with one slicer set to a value a chart's bar or a cell names, or
 *  cleared when it already holds it (a second click). The slicer is in the address, so the page, its print and its
 *  Excel file all follow it. */
export function pickHref(ctx: Ctx, param: string, value: string): string | null {
  if (!value || !ctx.slug) return null;
  const qs = new URLSearchParams(ctx.addr ?? "");
  if (qs.get(param) === value) qs.delete(param); else qs.set(param, value);
  const q = qs.toString();
  return `/reports/${ctx.slug}${q ? `?${q}` : ""}`;
}
