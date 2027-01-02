// The three things of the day (#1347; R033, docs/system.md): what a person hears first. In this order, the first three there
// are: the department that holds the most late orders, the request to a department most past its day, the longest queue whose
// days are known, the papers not in. Each is a figure another page shows, with the page it opens. Pure.
import type { AskState } from "@/lib/domain/deptAsks";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { LINE_NAME, type ProductLine } from "@/lib/domain/lines";
import { machinesHref, ordersHref, ordersNowHref } from "@/lib/domain/links";
import { CALL_TITLE, type CallGroup, type CallTo } from "@/lib/domain/orderCalls";
import type { MapLine } from "./factoryMap";
import type { MissingPaper } from "./papersNudge";

export interface Thing {
  kind: "late" | "ask" | "queue" | "paper"; line: ProductLine | null;
  /** The department to talk to; "" where none is named. */ to: string;
  /** The BoM it is about, and its order; "" for a group. */ bom: string; mo: string;
  /** Orders, units short, working days, papers; null for a request in plain words. */ figure: number | null; unit: "orders" | "units" | "days" | "papers" | "";
  title: string; says: string; href: string;
}
export interface ThingsFrom {
  /** The late orders by who to call, the most first (callsOf). */ late: readonly Pick<CallGroup, "to" | "rows">[];
  asks: readonly { state: AskState; line: ProductLine; to: string; bom: string; mo: string; what: string; due: string; qty: number | null; came: number | null; short: number | null }[];
  map: readonly MapLine[]; /** The departments' papers and the machines' that a day owes, as Today counts them. */ papers: { day: string; missing: readonly MissingPaper[]; machines: readonly { machine: string; shift: string }[] } | null;
}
const DEPT: Partial<Record<CallTo, string>> = { Cut: "Cutting", Pressing: "Pressing", Bending: "Bending", Welding: "Welding", ShotBlast: "Shot blasting", Painting: "Painting", made: "Area 2" };
const some = (n: number, one: string) => `${formatFigure(n)} ${one}${n === 1 ? "" : "s"}`;

function lateThing([first]: ThingsFrom["late"]): Thing | null {
  if (!first?.rows.length) return null;
  const top = first.rows[0], lines = new Set(first.rows.map((r) => r.line)), n = first.rows.length;
  return { kind: "late", line: lines.size === 1 ? top.line : null, to: DEPT[first.to] ?? "", bom: top.bom, mo: top.mo, figure: n, unit: "orders",
    title: `${CALL_TITLE[first.to]}: ${some(n, "late order")}`, says: `The oldest is ${top.bom || top.mo}, ${some(top.daysLate ?? 0, "day")} late, ${formatFigure(top.left)} left`, href: `/orders?${lines.size === 1 ? `line=${top.line}&` : ""}ask=${first.to}` };
}
function askThing(asks: ThingsFrom["asks"]): Thing | null {
  const missed = asks.filter((a) => a.state === "missed" || a.state === "past").sort((a, b) => a.due.localeCompare(b.due)), a = missed[0];
  if (!a) return null;
  const more = missed.length - 1;
  return { kind: "ask", line: a.line, to: a.to, bom: a.bom, mo: a.mo, figure: a.qty === null ? null : a.short ?? 0, unit: a.qty === null ? "" : "units",
    title: a.qty === null ? `${a.to ? `${a.to}, not` : "Not"} done yet: ${a.what}` : `${a.to} did not bring ${a.what}`, says: `${a.bom || a.mo ? `${a.bom || a.mo}, a` : "A"}sked for by ${formatDayShort(a.due)}${a.qty === null ? "" : `, ${formatFigure(a.came ?? 0)} of ${formatFigure(a.qty)} came`}${more > 0 ? `, and ${some(more, "more request")} past ${more === 1 ? "its" : "their"} day` : ""}`, href: ordersNowHref("asked") };
}
function queueThing(map: ThingsFrom["map"]): Thing | null {
  const [top] = map.flatMap((m) => m.stops.flatMap((s) => (s.days ? [{ line: m.line, s, days: s.days }] : []))).sort((a, b) => b.days - a.days);
  if (!top) return null;
  const days = top.days < 11 ? Math.round(top.days * 10) / 10 : Math.round(top.days);
  return { kind: "queue", line: top.line, to: top.s.name, bom: "", mo: "", figure: top.days, unit: "days",
    title: `${top.s.name} has ${some(days, "day")} of work waiting`, says: `${LINE_NAME[top.line]}: ${top.s.what}, ${top.s.sure}`, href: `${ordersHref("station", top.line)}&at=${top.s.station}` };
}
function paperThing(papers: ThingsFrom["papers"]): Thing | null {
  if (!papers || !(papers.missing.length + papers.machines.length)) return null;
  // a department's paper of a shift once, whatever lines it is for
  const owed = [...new Set(papers.missing.map((m) => `${m.dept}, ${m.shift.toLowerCase()} shift`)), ...papers.machines.map((m) => `${m.machine}, ${m.shift.toLowerCase()} shift`)];
  return { kind: "paper", line: null, to: papers.missing[0]?.dept ?? "", bom: "", mo: "", figure: owed.length, unit: "papers",
    title: `${some(owed.length, "paper")} of ${formatDayShort(papers.day)} not in`, says: `${owed.slice(0, 3).join("; ")}${owed.length > 3 ? `; and ${owed.length - 3} more` : ""}`, href: machinesHref(papers.day) };
}

export const threeThings = (x: ThingsFrom): Thing[] => [lateThing(x.late), askThing(x.asks), queueThing(x.map), paperThing(x.papers)].filter((t) => t !== null).slice(0, 3);
