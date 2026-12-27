// Where the assistant can lead (ADR 0142): the app's own pages by a fixed name, each with the few address words it may
// set. The one place to change when a page's address does.

import type { ProductLine } from "@/lib/domain/lines";
import type { SourceId } from "@/lib/domain/reports/sources";
import { Refused } from "./ask";
import type { Ledger } from "./ledger";
import { cutTo } from "./words";

interface Place { about: string; path: string; takes: Readonly<Record<string, string>>; fixed?: Readonly<Record<string, string>> }

/** `takes`: the word the model sets and the address's own. */
export const PLACES = {
  today: { about: "the day's state", path: "/today", takes: { day: "day", shift: "shift" } },
  orders: { about: "the open orders of a line", path: "/orders", takes: { line: "line", search: "find" }, fixed: { view: "order" } },
  late_orders: { about: "the late orders by who to call, and what will be late", path: "/orders", takes: { line: "line" } },
  plans: { about: "will each month plan finish, what is left by type, the queues of the stations", path: "/plans", takes: { line: "of" } },
  week_plan: { about: "the transformers' plan of the week, day by day", path: "/plans", takes: {}, fixed: { view: "week" } },
  delay_notes: { about: "the delay reasons, where a reason is written", path: "/orders", takes: { line: "line", search: "find" }, fixed: { view: "delays" } },
  order: { about: "one order whole", path: "/trace", takes: { order: "mo", line: "line" } },
  records: { about: "the recorded rows of a day", path: "/records", takes: { day: "day", shift: "shift", search: "q" } },
  attendance: { about: "the attendance of a day", path: "/records", takes: { day: "day" }, fixed: { view: "attendance" } },
  stops: { about: "the machine stops of a day", path: "/records", takes: { day: "day" }, fixed: { view: "stops" } },
  handover: { about: "what is painted and not sent out yet", path: "/orders", takes: {}, fixed: { view: "handover" } },
  deliveries: { about: "what was sent out", path: "/orders", takes: { search: "q" }, fixed: { view: "handover", step: "mtr" } },
  reports: { about: "the reports and their Excel files", path: "/reports", takes: { day: "day" } },
  checks: { about: "what is wrong or missing in the records", path: "/reports/checks", takes: {} },
  parts_maps: { about: "the parts maps", path: "/admin/library", takes: {} },
} as const satisfies Record<string, Place>;
export type PlaceId = keyof typeof PLACES;
export const isPlace = (x: string): x is PlaceId => Object.hasOwn(PLACES, x);

const OK: Readonly<Record<string, RegExp>> = { day: /^\d{4}-\d{2}-\d{2}$/, line: /^(TR|LV|MB)$/, shift: /^(full|day|night)$/ };

export function hrefOfPlace(id: PlaceId, with_: Readonly<Record<string, string | undefined>>): string {
  const p: Place = PLACES[id], qs = new URLSearchParams(p.fixed);
  for (const [k, v] of Object.entries(with_)) {
    if (!v) continue;
    if (!p.takes[k]) throw new Refused(`The page "${id}" does not take "${k}". It takes: ${Object.keys(p.takes).join(", ") || "nothing"}.`);
    if (OK[k] && !OK[k].test(v)) throw new Refused(`"${k}" is not written as it has to be${k === "day" ? ": year-month-day, or the symbol of a day" : ""}.`);
    qs.set(p.takes[k], cutTo(v, 120));
  }
  if (id === "order" && !with_.order) throw new Refused("Say which order.");
  const q = qs.toString();
  return `${p.path}${q ? `?${q}` : ""}`;
}

const OPENS: Partial<Record<SourceId, PlaceId>> = {
  orders: "orders", lines: "orders", moStages: "orders", missingParts: "orders", atRisk: "orders", componentFinish: "orders", stuckWork: "orders", wipAging: "orders", delays: "delay_notes",
  papers: "records", extraWork: "records", attendance: "attendance", deptAttendance: "attendance", stops: "stops", mtr: "deliveries", notSupplied: "handover", checks: "checks", quality: "checks",
};
/** The page where the rows of a read stand, for the sources under an answer. */
export function hrefOfRead(id: SourceId, at: { day?: string; line?: ProductLine | null }): string {
  const place = OPENS[id] ?? "reports", takes: Readonly<Record<string, string>> = PLACES[place].takes;
  return hrefOfPlace(place, { ...(at.day && takes.day ? { day: at.day } : {}), ...(at.line && takes.line ? { line: at.line } : {}) });
}

/** The page a question is asked on, for the model: what it is, and the order, line and day open on it. */
export function placeSaid(address: string, ledger: Ledger): string {
  let at: URL;
  try { at = new URL(address, "http://app"); } catch { return ""; }
  const q = at.searchParams, view = Object.entries(PLACES as Record<string, Place>).filter(([, p]) => p.path === at.pathname);
  const words = (p: Place) => Object.entries(p.fixed ?? {});
  // the place whose every word stands in the address, the one that says most first
  const best = view.filter(([, p]) => words(p).every(([k, v]) => q.get(k) === v)).sort((a, b) => words(b[1]).length - words(a[1]).length)[0];
  if (!best) return "";
  const mo = at.pathname === "/trace" ? q.get("mo")?.trim() : "", line = q.get("line") ?? q.get("of") ?? "", day = q.get("day") ?? "";
  return [
    `The person is on the page "${best[0]}": ${best[1].about}.`,
    mo ? `${ledger.name("O", cutTo(mo, 60))} is open there: "this order" means it.` : "",
    OK.line.test(line) ? `The line on it is ${line}.` : "",
    OK.day.test(day) ? `The day on it is ${day}.` : "",
  ].filter(Boolean).join(" ");
}
