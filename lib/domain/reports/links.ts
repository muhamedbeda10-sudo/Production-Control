// Where a report's figure leads (ADR 0107, #802): one of the app's screens by a fixed name, with only that screen's own
// address parameters, or a page of a report (a drill). Every parameter is a text whose slots the row and the report's
// filters fill (template.ts); an empty one stays (the filter named as off). A definition never holds an address of its own, so a link stays
// inside the app and keeps working when a screen's path moves (it moves here once).

import { fillRaw, type Ctx, type Row } from "./template";
import type { LinkSpec } from "./spec";

interface Target { path: string; params: readonly string[]; about: string }

/** The screens a report may link to, with the address parameters each reads. */
export const LINK_TARGETS = {
  log: { path: "/log", params: ["day", "from", "to", "output", "shift", "lineOf", "kind", "q"], about: "Log: a day's or a period's recorded rows (output = stage, kind=extra = extra work, lineOf = TR/LV/MB; the attendance is /shifts)" },
  machines: { path: "/log/machines", params: ["day", "from", "to", "q"], about: "Log › Machine output" },
  mtr: { path: "/log/mtr", params: ["from", "to", "q"], about: "Log › MTR rows" },
  quality: { path: "/log/quality", params: [], about: "Log › Data quality" },
  shifts: { path: "/shifts", params: ["day", "view"], about: "Attendance (view empty) or Machine stops (view=downtime)" },
  tracker: { path: "/tracker", params: ["line", "month", "status", "stage", "closed", "view", "q"], about: "Plan Tracker: line, plan month (the tracker's month name), status (all, closed, delayed, missing), stage (its Dept pick)" },
  trace: { path: "/trace", params: ["mo", "bom", "line"], about: "Trace of an MO or a BoM" },
  order: { path: "/tracker/find", params: ["mo", "bom", "soi", "line"], about: "An MO, BoM or SOI on its line's Plan Tracker" },
  orders: { path: "/orders", params: ["line"], about: "Planning › Orders" },
  row: { path: "", params: ["field"], about: "The address a source's row carries itself (Data quality's fix link), in its field named" },
  report: { path: "/reports", params: ["slug", "page", "hash"], about: "A report (slug; page = its page id, a row's field too: an empty one = no link; hash = a block id) with the report's filters (day, from, to, shift, month, line) and a table's filter words. A link to a page of the same report leads inside its Excel file too (to the rows its filter words pick)" },
} as const satisfies Record<string, Target>;
export type LinkTarget = keyof typeof LINK_TARGETS;
export const LINK_NAMES = Object.keys(LINK_TARGETS) as LinkTarget[];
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
  const qs = new URLSearchParams();
  let path: string = LINK_TARGETS[link.screen].path, hash = "";
  for (const [k, t] of Object.entries(link)) {
    if (k === "screen" || typeof t !== "string") continue;
    const v = fillRaw(t, row, ctx);
    if (link.screen === "report" && k === "page" && !v) return null; // a drill whose row names no page leads nowhere
    if (link.screen === "report" && (k === "slug" || k === "hash")) {
      if (k === "slug") { if (!/^[a-z0-9-]+$/.test(v)) return null; path = `/reports/${v}`; }
      else if (/^[A-Za-z0-9-]+$/.test(v)) hash = `#${v}`;
      continue;
    }
    qs.set(k, v); // an empty one too: the address names the filter as off, so a saved one does not narrow it
  }
  if (link.screen === "report" && path === "/reports") path = ctx.slug ? `/reports/${ctx.slug}` : path;
  const q = qs.toString();
  return `${path}${q ? `?${q}` : ""}${hash}`;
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

/** A day's delayed MOs, where their delay notes are typed: the Production report's Delayed MOs page (#819; the
 *  Dashboard report that held the orders table was removed 15-12). The app's own links to them go through here. */
export function delayedMosHref(day?: string | null): string {
  return `/reports/production?${new URLSearchParams({ ...(day ? { day } : {}), page: "delayed" })}#delayed-mos`;
}
