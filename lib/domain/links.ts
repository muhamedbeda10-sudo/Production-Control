// Cross-page links that have to remember WHERE the reader came from.
//
// /orders is the open orders by who to call; /plans?view=week is one weekly plan (?plan=). A link
// back from an order's page names the one the reader left, and the product line (?line=): it opens on that line, whoever
// follows it.

import { LINE_PARAM, hrefWithLine, type ProductLine } from "./lines";

/** Where a "back to the orders" link should point. */
export function trackerHref(planNo = 0, view?: string, line?: ProductLine): string {
  const weekly = view === "weekly", qs = new URLSearchParams();
  if (weekly) qs.set("view", "week");
  if (weekly && planNo > 0) qs.set("plan", String(planNo));
  if (line) qs.set(LINE_PARAM, line);
  const s = qs.toString();
  const path = weekly ? "/plans" : "/orders";
  return s ? `${path}?${s}` : path;
}

/** The Plans page (ADR 0141): one month plan as a grid, which it opens on (#1459), will the month finish, every plan and
 *  what happened to it, one week's promises, or a list beside the plan. A line is named only where a view opens on one. */
export type PlansView = "plan" | "month" | "all" | "week" | "months" | "compare" | "machines";
export const plansHref = (view: PlansView = "plan", line?: ProductLine): string => (view === "plan" ? (line ? `/plans?${LINE_PARAM}=${line}` : "/plans") : `/plans?view=${view}${line ? `&${LINE_PARAM}=${line}` : ""}`);

/** The Orders page of a line: its open orders by who to call, all of them in one list, what each station can take now,
 *  or every delay noted. */
export const ordersHref = (view: "orders" | "order" | "station" | "delays", line: ProductLine): string => { const h = hrefWithLine("/orders", line); return view === "orders" ? h : `${h}&view=${view}`; };

/** The recorded rows of Records narrowed to what is named; an empty word is left out. */
export const recordsHref = (at: Record<string, string>): string => `/records?${new URLSearchParams([["view", "rows"], ...Object.entries(at)].filter(([, v]) => v).reduce<[string, string][]>((all, [k, v]) => [...all.filter(([x]) => x !== k), [k, v]], []))}`;

/** One recorded row among its day's rows, its photo beside it when it has one. */
export const rowHref = (r: { id: number; day: string; recording: number | null }): string => recordsHref({ day: r.day, paper: r.recording === null ? "" : String(r.recording), row: String(r.id) });

/** Today's machines, and over them the papers the day still owes. */
export const machinesHref = (day?: string): string => `/today?view=machines${day ? `&day=${day}` : ""}`;
/** A machine's day on Today, open beside it. */
export const machineHref = (machine: string, day?: string): string => `/today?${new URLSearchParams({ view: "machines", ...(day ? { day } : {}), open: `m:${machine}` })}`;

/** One month plan of a line: its BoMs, its orders and how far each has got. */
export const planHref = (line: ProductLine, month: string): string => `/plans?${new URLSearchParams({ [LINE_PARAM]: line, month: month || "none" })}`;
/** All that happened to a plan, open among every plan. */
export const planHistoryHref = (line: ProductLine, month: string): string => `/plans?${new URLSearchParams({ view: "all", month, plan: planKeyOf(line, month) })}`;
/** A month plan's key, as the plans' history names it. */
export const planKeyOf = (line: ProductLine, month: string): string => `${line}|${month}`;

/** Orders over the lines together: what the day's papers worked on, what is finished (#1324), and what was asked of the departments (#1345). */
export const ordersNowHref = (view: "now" | "finished" | "asked"): string => `/orders?view=${view}`;

export type HandoverStep = "give" | "tolog" | "logged" | "closed" | "mtr";
/** The handover's lists inside Orders (ADR 0141): what Area 2 has to take, what is finished and not logged, the closing
 *  log, what is closed on the ERP, and the MTR's own rows. */
export const handoverHref = (step: HandoverStep = "give"): string => `/orders?view=handover${step === "give" ? "" : `&step=${step}`}`;

/** The Orders page of `line`, an order a row, opened on one order or code: the search on it, every other filter off,
 *  the closed orders too when it is closed. */
export function trackerFindHref(line: ProductLine, text: string, closed: boolean): string {
  const qs = new URLSearchParams({ [LINE_PARAM]: line, view: "order", find: text });
  // the closed orders are sent only when asked for (?closed=1)
  if (closed) { qs.set("status", "all"); qs.set("closed", "1"); }
  return `/orders?${qs}`;
}

/** The words an older /orders address carried (a kept link, a report's), in today's: its search, its Late and No parts
 *  map filters, and a grouping, which only the list of orders has. Null when it carries none. */
export function ordersAddress(sp: Record<string, string | string[] | undefined>): string | null {
  const one = (k: string) => { const v = sp[k]; return (Array.isArray(v) ? v[0] : v) ?? ""; };
  // the handover's lists read their own search
  if (one("view") === "handover") return null;
  // the plans and the week have a page of their own (#1325), with the words they had here
  if (one("view") === "week" || one("view") === "plans") {
    const qs = new URLSearchParams({ view: one("view") === "week" ? "week" : "all" });
    for (const k of Object.keys(sp)) if (k !== "view" && one(k)) qs.set(k, one(k));
    return `/plans?${qs}`;
  }
  // a station named with no view is that station's list, which the page once opened on
  if (one("at") && !one("view")) return `/orders?${new URLSearchParams([...Object.keys(sp).filter((k) => one(k)).map((k) => [k, one(k)]), ["view", "station"]])}`;
  // the words only the list of orders reads: an address that has one and names no view is that list's
  const lists = ["by", "status", "month", "week", "closed", "only", "held", "find", "kind"].some((k) => one(k)) && !one("view");
  const old = lists || ["q", "late", "nomap", "nowhy", "family"].some((k) => sp[k] !== undefined);
  if (!old) return null;
  const qs = new URLSearchParams();
  for (const k of Object.keys(sp)) if (!["q", "late", "nomap", "nowhy", "family"].includes(k) && one(k)) qs.set(k, one(k));
  if (one("q")) qs.set("find", one("q"));
  if (one("late")) qs.set("only", "late"); else if (one("nowhy")) qs.set("only", "unsaid"); else if (one("nomap")) qs.set("only", "nomap");
  if (!qs.get("view") && (lists || qs.has("find") || qs.has("only"))) qs.set("view", "order");
  const s = qs.toString();
  return s ? `/orders?${s}` : "/orders";
}

/** A /trace link for one MO or BOM, carrying the origin so the trip back lands
 *  on the table it started from. `mo` wins when both are given — that is the
 *  narrower scope, and it is what the trace page itself prefers. `line` names
 *  the side to trace; without it an MO opens on its own order's line and a
 *  BOM on the reader's. */
export function traceHref(target: { mo?: string | null; bom?: string | null; line?: ProductLine }, planNo = 0, view?: string): string {
  const qs = new URLSearchParams();
  if (target.mo) qs.set("mo", target.mo);
  else if (target.bom) qs.set("bom", target.bom);
  if (planNo > 0) qs.set("plan", String(planNo));
  if (view === "weekly") qs.set("view", "weekly");
  if (target.line) qs.set(LINE_PARAM, target.line);
  return `/trace?${qs.toString()}`;
}

/** Where an order's (MO), a code's (BOM) or a sales order's (SOI) link leads
 *  from every screen but Orders itself: its line's Orders,
 *  every saved filter off and the list searched for it (app/orders/find).
 *  Only the orders' own links open the trace (traceHref). The narrowest
 *  wins when several are given — the MO, then the BOM, then the SOI; without
 *  `line` an MO opens on its own order's line, an SOI on its orders', and a
 *  BOM on the reader's. */
export function orderHref(target: { mo?: string | null; bom?: string | null; soi?: string | null; line?: ProductLine }): string {
  const qs = new URLSearchParams();
  if (target.mo) qs.set("mo", target.mo);
  else if (target.bom) qs.set("bom", target.bom);
  else if (target.soi) qs.set("soi", target.soi);
  if (target.line) qs.set(LINE_PARAM, target.line);
  return `/orders/find?${qs.toString()}`;
}

/** What that link opens, once the registry is read: the tracker's search —
 *  the closed orders with it when the order is closed, or the code or the
 *  SOI has none open — or the trace, for what the tracker has no row of (an
 *  MO only in the log, a code of no order) and for an account that does not
 *  see the tracker. An SOI has no trace of its own: one of its orders'
 *  (`soiMo`) stands for it, and with none the tracker's search says so. */
export function orderLanding(
  target: { mo: string; bom: string; soi?: string; soiMo?: string; line: ProductLine },
  found: { orders: number; open: number },
  seesTracker: boolean,
): { to: "trace"; href: string } | { to: "tracker"; line: ProductLine; text: string; closed: boolean } {
  const text = target.mo || target.bom || target.soi || "";
  if (!seesTracker || found.orders === 0) {
    if (target.mo || target.bom) return { to: "trace", href: traceHref(target) };
    if (target.soiMo) return { to: "trace", href: traceHref({ mo: target.soiMo, line: target.line }) };
    return { to: "tracker", line: target.line, text, closed: false };
  }
  return { to: "tracker", line: target.line, text, closed: found.open === 0 };
}

/** A line's parts maps on Setup › Configuration (ADR 0043): a transformer BoM's map opened on it; the LV panels' and
 *  meter boxes' open on the line (a row of theirs: `rowMapHref`). */
export function partsMapHref(line: ProductLine, bom?: string | null): string {
  const q = new URLSearchParams({ table: "maps", line });
  if (bom && line === "TR") q.set("bom", bom);
  return `/admin/library?${q}`;
}

/** The parts map a recorded row counts by (`mo` = the order written on the paper, not the one it was placed on), opened on Setup: the page finds it as the engine does (`countedMap`), so a line
 *  is never added to an empty map beside it. */
export function rowMapHref(row: { line: ProductLine; bom: string; fg: string; mo: string; part: string }): string {
  const q = new URLSearchParams({ table: "maps", line: row.line });
  for (const [k, v] of [["of", row.bom || row.fg], ["mo", row.mo], ["fg", row.fg], ["part", row.part]] as const) if (v) q.set(k, v);
  return `/admin/library?${q}`;
}
