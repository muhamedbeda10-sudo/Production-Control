// A screen's filters live in its address (UI2-4, #285): a link or a bookmark
// opens the same rows, Back undoes a filter, and a Dashboard figure opens its
// screen already filtered. The browser keeps the last ones too (per tab, per
// line), so a screen left and opened again from the menu reopens on them.
//
// A filter is named by a saved key, `<group>.<name>` ("tracker.month"); the
// group is the screen's set of filters and names the address parameter of
// each. When the address names ANY filter of a group, it names them all: one
// it leaves out is at its start value, never a value kept from an earlier
// visit, so a figure's link shows exactly that figure's rows.

/** Each group's filters: saved name → address parameter. The parameters are
 *  the ones the Dashboard's links have always used. */
export const FILTER_PARAMS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  tracker: { q: "q", status: "status", month: "month", deptStage: "stage", closeoutCol: "closeout", week: "week", material: "material", hideDone: "hideDone", prep: "prep" },
  lvtracker: { q: "q", product: "product", status: "status", month: "month", week: "week", deptStage: "stage", closeoutCol: "closeout", hideDone: "hideDone", prep: "prep" },
  wtracker: { q: "q", stage: "stage", hideDone: "hideDone", closeout: "closeout" },
  orders: { q: "q", source: "source" },
  "orders.weekly": { q: "q" },
  // the Log's line is not ?line=: that one is the active line of a line screen (the proxy reads it)
  log: { q: "q", line: "lineOf", shift: "shift", stage: "stage", changed: "changed", voided: "voided" },
  material: { q: "q", part: "part", by: "by", period: "period", removed: "removed", source: "source" },
};

/** The group and address parameter of a saved key; null for a key no group lists (kept in the browser only). */
export function filterParam(key: string): { group: string; param: string } | null {
  const dot = key.lastIndexOf(".");
  if (dot < 0) return null;
  const group = key.slice(0, dot);
  const param = FILTER_PARAMS[group]?.[key.slice(dot + 1)];
  return param ? { group, param } : null;
}

/** Whether the address names any filter of `group`. */
export function groupInAddress(group: string, search: URLSearchParams): boolean {
  const params = FILTER_PARAMS[group];
  return !!params && Object.values(params).some((p) => search.has(p));
}

/** A filter's value from the address: what it names, else the start value. */
export function filterFromAddress(key: string, search: URLSearchParams, initial: string): string {
  const at = filterParam(key);
  return (at && search.get(at.param)) ?? initial;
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

/** Search typed letter by letter replaces the history entry; any other pick adds one, so Back undoes it. */
export const historyMode = (param: string): "replace" | "push" => (param === "q" ? "replace" : "push");
