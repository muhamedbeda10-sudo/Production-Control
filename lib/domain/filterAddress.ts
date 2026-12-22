// A screen's filters live in its address (UI2-4, #285): a link or a bookmark
// opens the same rows, Back undoes a filter, and a Dashboard figure opens its
// screen already filtered. A screen left and opened again from the menu
// reopens on them through its RememberLastVisit (per line, per view), the one
// place that keeps a tab where it was left.
//
// A filter is named by a saved key, `<group>.<name>` ("tracker.month"); the
// group is the screen's set of filters and names the address parameter of
// each. When the address names ANY filter of a group, it names them all: one
// it leaves out is at its start value, never a value kept from an earlier
// visit, so a figure's link shows exactly that figure's rows.

/** Each group's filters: saved name → address parameter. The parameters are
 *  the ones the Dashboard's links have always used. */
export const FILTER_PARAMS = {
  // the Orders page (#1256): what its groups are by, the late ones alone, and the Plan Tracker's own filters
  board: { q: "q", by: "by", late: "late", status: "status", month: "month", week: "week", noMap: "nomap" },
  tracker: { q: "q", status: "status", month: "month", deptStage: "stage", week: "week", hideDone: "hideDone", noMap: "nomap", face: "face" },
  lvtracker: { q: "q", product: "product", status: "status", month: "month", week: "week", deptStage: "stage", hideDone: "hideDone", face: "face" },
  wtracker: { q: "q", stage: "stage", hideDone: "hideDone" },
  orders: { q: "q", source: "source", urgent: "urgent" },
  "orders.weekly": { q: "q" },
  // the Log's line is not ?line=: that one is the active line of a line screen (the proxy reads it)
  log: { output: "output", q: "q", line: "lineOf", shift: "shift", stage: "stage", changed: "changed", voided: "voided", review: "review", unreviewed: "unreviewed", why: "why", cell: "of" },
  // the Log's MTR view (#456); its period is ?from=&to= (the date filter's own)
  mtr: { q: "q", gone: "gone" },
  // the Log's Data quality view (brief phase 4); its view is ?view=
  quality: { q: "q", show: "show", source: "source", severity: "severity", line: "lineOf" },
  // Requests (#998)
  requests: { q: "q", status: "status", kind: "kind", from: "from" },
  // the Log's Delays view (#1006)
  delays: { q: "q", state: "state", line: "lineOf", reason: "reason" },
  // Trace's landing: the active BoMs (#536)
  trace: { q: "q", state: "state", plan: "in" },
  // the Dashboard's orders table (the Management report's, #511, #782); its day is ?day= (the Dashboard's own)
  mgmt: { line: "lineOf", status: "status", reason: "reason", q: "q" },
  // Setup › Configuration's table (its table and model are ?table=&model=, the server's own)
  library: { q: "q", kind: "kind", pick: "pick" },
} as const satisfies Record<string, Record<string, string>>;

type Groups = typeof FILTER_PARAMS;
/** A filter's saved key, `<group>.<name>`: only a registered filter has one, so every filter is in the address. */
export type FilterKey = { [G in keyof Groups]: `${G}.${keyof Groups[G] & string}` }[keyof Groups];

/** The address parameter of a saved key. */
export function filterParam(key: FilterKey): string {
  const dot = key.lastIndexOf(".");
  return (FILTER_PARAMS[key.slice(0, dot) as keyof Groups] as Record<string, string>)[key.slice(dot + 1)];
}

const ALL_PARAMS: ReadonlySet<string> = new Set(Object.values(FILTER_PARAMS).flatMap((g) => Object.values(g)));

/** Whether two addresses of one screen differ in filters only — what the browser draws, so moving
 *  between them needs no new page from the server. */
export function filtersOnlyDiffer(from: string, to: string): boolean {
  const [fp, fq = ""] = from.split("?"), [tp, tq = ""] = to.split("?");
  if (fp !== tp) return false;
  const a = new URLSearchParams(fq), b = new URLSearchParams(tq);
  return [...new Set([...a.keys(), ...b.keys()])].every((k) => a.get(k) === b.get(k) || (k !== "output" && ALL_PARAMS.has(k)));
}

/** The query with one filter set: a value at its start is left out, so an
 *  unfiltered screen keeps a clean address. The rest of the query stays. */
export function queryWith(search: string | URLSearchParams, param: string, value: string, initial: string): string {
  const next = new URLSearchParams(search);
  if (value === initial) next.delete(param);
  else next.set(param, value); // "" too, where the start is not "" (Material's "Any source")
  const s = next.toString();
  return s ? `?${s}` : "";
}

/** A filter that holds several choices keeps them in one value, joined by this (`Stage: Cutting, Welding` = "Cutting|Welding"). */
export const MULTI_SEP = "|";

/** The choices a filter's value holds: none for "no filter". */
export function filterValues(value: string): string[] {
  return value ? value.split(MULTI_SEP).filter(Boolean) : [];
}

/** Whether a row's own value passes a filter of one or several choices (an empty filter passes every row). */
export function filterMatch(value: string, own: string | null | undefined): boolean {
  if (!value) return true;
  return filterValues(value).includes(own ?? "");
}
