// Cross-page links that have to remember WHERE the reader came from.
//
// The Plan Tracker is two tables behind one route: /tracker is the monthly
// registry, /tracker?view=weekly is one weekly plan. So a plain `plan=30` on a
// link back to the tracker is not enough — the tracker would open monthly and
// the reader who came from the weekly plan would land on the wrong table. The
// view travels with the link instead. So does the product line (?line=):
// a link from one line's screen opens on that line, whoever follows it.
//
// The tracker reopens where it was left (components/RememberLastVisit.tsx), so
// a link that must land on the monthly sheet whatever was left — a search for
// one order — names it outright (`view=monthly`).

import { LINE_PARAM, type ProductLine } from "./lines";

/** Where a "back to the tracker" link should point. */
export function trackerHref(planNo = 0, view?: string, line?: ProductLine): string {
  const qs = new URLSearchParams();
  if (view === "weekly" || view === "monthly") qs.set("view", view);
  // the monthly table has no plan concept — the number is only meaningful to
  // the weekly view (and harmless elsewhere, which is the existing behaviour)
  if (planNo > 0) qs.set("plan", String(planNo));
  if (line) qs.set(LINE_PARAM, line);
  const s = qs.toString();
  return s ? `/tracker?${s}` : "/tracker";
}

/** A line's Plan Tracker on its orders on hold. */
export function trackerHoldHref(line: ProductLine): string {
  return `/tracker?status=hold&${LINE_PARAM}=${line}`;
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
 *  from every screen but the Plan Tracker itself: its line's Plan Tracker,
 *  every saved filter off and the sheet searched for it (app/tracker/find).
 *  Only the tracker's own links open the trace (traceHref). The narrowest
 *  wins when several are given — the MO, then the BOM, then the SOI; without
 *  `line` an MO opens on its own order's line, an SOI on its orders', and a
 *  BOM on the reader's. */
export function orderHref(target: { mo?: string | null; bom?: string | null; soi?: string | null; line?: ProductLine }): string {
  const qs = new URLSearchParams();
  if (target.mo) qs.set("mo", target.mo);
  else if (target.bom) qs.set("bom", target.bom);
  else if (target.soi) qs.set("soi", target.soi);
  if (target.line) qs.set(LINE_PARAM, target.line);
  return `/tracker/find?${qs.toString()}`;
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

/** The Close-out log over a period (every day when `fromISO` is null), on a line. */
export function closeoutLogHref(fromISO: string | null, toISO: string, line?: ProductLine): string {
  const qs = new URLSearchParams({ day: fromISO ? (fromISO === toISO ? fromISO : `${fromISO}..${toISO}`) : "all" });
  if (line) qs.set(LINE_PARAM, line);
  return `/closeout?${qs.toString()}`;
}

/** A file of the person's own in the assistant's chat: its download, and the
 *  same sheet as a PDF report (lib/domain/aiFiles.ts reads them back). */
export const aiFileHref = (id: number) => `/api/ai/files/${id}`;
export const aiPdfHref = (id: number) => `/api/ai/files/${id}/pdf`;
/** The form a saved report keeps, as it was saved. */
export const reportFormHref = (reportId: number) => `/api/ai/reports/${reportId}/form`;
