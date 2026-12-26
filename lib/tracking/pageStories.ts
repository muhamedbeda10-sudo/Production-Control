// What each page of the menu tells about itself when its story is opened (#1319): the question it answers, how it
// stands, what that means and what there is to decide. Every figure is one the page shows already: these only put them
// into sentences. Pure.
import { formatFigure } from "@/lib/domain/format";
import { LINE_NAME, LINE_WORD, type ProductLine } from "@/lib/domain/lines";
import { HELD_LABEL } from "@/lib/domain/orderBoard";
import type { OrderRow } from "@/lib/domain/orderList";
import { STATION_LABEL, type Station, type StationList } from "@/lib/domain/stationList";
import { totals, type Decision } from "./decideFirst";
import { perDay, queueTitle, roadsTitle, type PlanRoad, type StationQueue } from "./monthDashboard";
import type { PaintedOrder } from "./paintedNotOnMtr";
import type { ReadinessItem } from "./reportReadiness";

export type StoryPage = "today" | "dashboard" | "orders" | "records" | "handover" | "report";
export interface StoryBar { id: string; label: string; value: number; why?: string; tone?: "danger" | "warning" }
export interface StoryWay { id: string; figure: string; says: string; why?: string; tone?: "danger" | "warning" | "success"; href: string }
export interface StoryBeat { title: string; text?: string; /** Where on the page it is seen, the first one in sight. */ lit?: string[] }
export interface PageStory { question: StoryBeat; now: StoryBeat & { bars?: StoryBar[] }; meaning: StoryBeat; decide: StoryBeat & { ways: StoryWay[] } }

const n = formatFigure, some = (x: number, one: string, many = `${one}s`) => `${n(x)} ${x === 1 ? one : many}`;
const is = (x: number) => (x === 1 ? "is" : "are");
const TABLE = [".hd-table-wrap"], NOTHING = "Nothing has to be decided here now";
const decide = (title: string, ways: StoryWay[], lit = TABLE): PageStory["decide"] => ({ title: ways.length ? title : NOTHING, lit, ways });

const DO: Record<Decision["kind"], string> = {
  late: "Push the late orders", soon: "Save the orders that will be late", plan: "Catch up with the plan", nothing: "Say what these pieces are",
  waiting: "Make the missing parts", stood: "Ask why the machines stood", outside: "Check the work outside the plan",
};
/** Today: the first rows of "Decide first", each with the page it opens. */
export function todayStory(rows: readonly { row: Decision; href: string }[], lines: readonly { line: ProductLine; late: number; left: number }[]): PageStory {
  const late = lines.reduce((x, l) => x + l.late, 0), first = rows[0]?.row, table = [".new-today .hd-table-wrap"];
  return {
    question: { title: "What has to be decided first?", text: "The three lines together, the most harmful first. Every row opens the page its figure is from.", lit: table },
    now: { title: late ? `${some(late, "order")} ${is(late)} late` : "No order is late", text: "What each line still has to make is on its own row.", lit: ['.new-today [aria-label="The lines and their types"]'], bars: lines.map((l) => ({ id: l.line, label: LINE_NAME[l.line], value: l.late, why: `${some(l.left, "unit")} left`, tone: l.late ? "danger" : undefined })) },
    meaning: first ? { title: `First: ${first.what}`, text: [first.where, first.much, first.since, first.holds].filter(Boolean).join(". "), lit: table } : { title: "Every plan finishes and no piece waits", lit: table },
    decide: decide("Start with these", rows.slice(0, 3).map(({ row: r, href }) => ({ id: `${r.kind}|${r.line ?? ""}`, figure: /^[\d,.]+/.exec(r.much)?.[0] ?? "!", says: `${DO[r.kind]}${r.line ? `: ${LINE_WORD[r.line]}` : ""}`, why: `${r.much}. ${r.holds}`, tone: r.tone, href })), table),
  };
}

/** Dashboard: whether the plans finish, and the station that holds the most days. */
export function dashboardStory(plans: readonly { road: PlanRoad; href: string }[], longest: readonly { queue: StationQueue; href: string }[]): PageStory {
  const roads = plans.map((p) => p.road), cards = [".dash-lines"], short = plans.filter((p) => p.road.state === "short").sort((a, b) => (a.road.end ?? 0) / a.road.planned - (b.road.end ?? 0) / b.road.planned);
  return {
    question: { title: "Will the month's plan finish, and what holds it?", text: "Each line on its own plan, at the pace of its last recorded days.", lit: cards },
    now: { title: roadsTitle(roads), lit: cards, bars: plans.filter((p) => p.road.end !== null).map(({ road: r }) => ({ id: r.line, label: LINE_NAME[r.line], value: Math.round(r.end!), why: `Of ${n(r.planned)} planned, by the month's end`, tone: r.state === "short" ? "danger" as const : undefined })) },
    meaning: { title: longest.length ? queueTitle(longest.map((q) => q.queue)) : "No station's queue is known in days", text: longest[0] ? `${longest[0].queue.component} waits there the longest.` : undefined, lit: [".new-today"] },
    decide: decide("Start with these", [
      ...short.slice(0, 2).map(({ road: r, href }) => ({ id: r.line, figure: n(r.left), says: `Catch up with the plan: ${LINE_WORD[r.line]}`, why: r.needs === null ? "Units left and no working day" : `Units left. It needs ${perDay(r.needs)} a working day and makes ${perDay(r.pace ?? 0)}`, tone: "danger" as const, href })),
      ...longest.map(({ queue: q, href }) => ({ id: "queue", figure: n(Math.round(q.days!)), says: `Clear the queue: ${q.label.toLowerCase().replace("lv", "LV")}`, why: "Working days to clear what waits there", tone: "warning" as const, href })),
    ], cards),
  };
}

const VERB: Record<Station, string> = { Cut: "Cut", Pressing: "Press", Bending: "Bend", Welding: "Weld", ShotBlast: "Blast", Painting: "Paint", Delivered: "Deliver" };
/** Orders by station: what stands ready, and the station with the most late orders. */
export function stationStory(list: StationList, stationHref: (s: Station) => string, orderHref: (mo: string) => string): PageStory {
  const busy = list.stations.filter((s) => s.ready > 0), strip = [".hd-countfilter", ...TABLE];
  const late = new Set(list.rows.filter((r) => r.late).map((r) => r.mo)).size, most = [...list.stations].sort((a, b) => b.late - a.late || b.ready - a.ready)[0];
  const seen = new Set<string>(), first = most ? list.rows.filter((r) => r.station === most.station && r.late && !r.toMake && r.ready > 0 && !seen.has(r.mo) && seen.add(r.mo)).slice(0, 2) : [];
  return {
    question: { title: "What can each station take now?", text: "An order can have work at several stations at once, so it stands under each of them.", lit: strip },
    now: { title: busy.length ? `${some(busy.length, "station")} ${busy.length === 1 ? "has" : "have"} work ready` : "Nothing waits at any station", text: "Components the station before has finished; at cutting, all that is not cut.", lit: strip,
      bars: [...busy].sort((a, b) => b.ready - a.ready).map((s) => ({ id: s.station, label: STATION_LABEL[s.station], value: s.ready, why: s.late ? `${some(s.late, "late order")}` : some(s.orders, "order"), tone: s.late ? "danger" : undefined })) },
    meaning: late && most?.late ? { title: `${most.late === late ? "Every late order has" : `${n(most.late)} of ${some(late, "late order")} ${most.late === 1 ? "has" : "have"}`} work at one station: ${STATION_LABEL[most.station].toLowerCase()}`, text: `${some(most.ready, "component")} stand${most.ready === 1 ? "s" : ""} there.`, lit: strip } : { title: "No late order waits at a station", lit: strip },
    decide: decide("Start where the late orders wait", [
      ...(most?.late ? [{ id: "station", figure: n(most.late), says: `Open ${STATION_LABEL[most.station].toLowerCase()}`, why: "Late orders with work there, the latest first", tone: "danger" as const, href: stationHref(most.station) }] : []),
      ...first.map((r) => ({ id: r.key, figure: n(r.ready), says: `${VERB[r.station]} the ${r.part.toLowerCase()} of ${r.mo}`, why: `${some(r.late!.daysLate, "day")} late`, tone: "danger" as const, href: orderHref(r.mo) })),
    ]),
  };
}

/** Orders by order: how many are late, where they are held and why. `only` = the list with one of its own filters on. */
export function orderStory(all: readonly OrderRow[], only: (chip: "soon" | "unsaid") => string, orderHref: (mo: string) => string): PageStory {
  const open = all.filter((r) => r.held !== "closed"), late = open.filter((r) => r.late).sort((a, b) => b.late!.daysLate - a.late!.daysLate), soon = open.filter((r) => r.expected).length, unsaid = late.filter((r) => !r.late!.reason).length;
  const held = totals(late, (r) => HELD_LABEL[r.held], () => 1), why = totals(late.filter((r) => r.late!.reason), (r) => r.late!.reason!, () => 1)[0], worst = late[0];
  return {
    question: { title: "Which order do I push, and what holds it?", text: "The latest order first, each with the component that holds it.", lit: TABLE },
    now: { title: `${late.length ? n(late.length) : "None"} of ${some(open.length, "open order")} ${is(late.length || 1)} late`, text: soon ? `${n(soon)} more will be late.` : "No other order due in the next three working days is expected late.", lit: [".hd-countfilter", ...TABLE], bars: held.map(([label, value]) => ({ id: label, label, value, tone: "danger" })) },
    meaning: held.length ? { title: `${n(held[0][1])} of the late orders ${is(held[0][1])} held at one place: ${held[0][0].toLowerCase()}`, text: [why && `The reason written most: ${why[0].toLowerCase()}, on ${some(why[1], "order")}`, unsaid && `${n(unsaid)} with no reason yet`].filter(Boolean).join(". "), lit: TABLE } : { title: "What is open is on its way", lit: TABLE },
    decide: decide("Start with these", [
      ...(worst ? [{ id: "worst", figure: n(worst.late!.daysLate), says: `Push ${worst.mo}`, why: `Days late, the most of all. Held at ${HELD_LABEL[worst.held].toLowerCase()}${worst.heldPart ? `, ${worst.heldPart.toLowerCase()}` : ""}`, tone: "danger" as const, href: orderHref(worst.mo) }] : []),
      ...(unsaid ? [{ id: "unsaid", figure: n(unsaid), says: "Write why they are late", why: "Tick several and write one reason for them", tone: "warning" as const, href: only("unsaid") }] : []),
      ...(soon ? [{ id: "soon", figure: n(soon), says: "Save the orders that will be late", why: "Expected after their due day at the line's target a day", tone: "warning" as const, href: only("soon") }] : []),
    ]),
  };
}

/** Records, to look at: the rows that ask, by reason and by machine. */
export function recordsStory(x: { total: number; look: number; kinds: readonly { kind: string; count: number }[]; machines: readonly { name: string; count: number; href: string }[]; missing: readonly { name: string }[]; papersHref: string }): PageStory {
  const top = x.machines[0], kind = x.kinds[0], beside = [".new-groups", ...TABLE];
  return {
    question: { title: "Is what was recorded right?", text: "The rows a paper wrote that look unusual, each beside its photo.", lit: TABLE },
    now: { title: !x.total ? "Nothing is recorded yet" : x.look ? `${n(x.look)} of ${some(x.total, "row")} ${x.look === 1 ? "asks" : "ask"} for a look` : `None of ${some(x.total, "row")} asks for a look`, text: x.missing.length ? `${some(x.missing.length, "paper")} ${is(x.missing.length)} not in yet.` : "Every paper is in.", lit: TABLE, bars: x.kinds.map((k) => ({ id: k.kind, label: k.kind, value: k.count, tone: "warning" })) },
    meaning: kind && top ? { title: `${kind.count === x.look ? "All" : n(kind.count)} of them for one reason: ${kind.kind.toLowerCase()}`, text: `The most stand on ${top.name}: ${some(top.count, "row")}.`, lit: beside } : { title: "The day's rows can be read as they are", lit: beside },
    decide: decide("Start with one machine's paper", [
      ...x.machines.slice(0, 2).map((m) => ({ id: m.name, figure: n(m.count), says: `Go through ${m.name}`, why: "Say it is right, or fix it beside its photo", tone: "warning" as const, href: m.href })),
      ...(x.missing.length ? [{ id: "missing", figure: n(x.missing.length), says: "Ask for the papers not in", why: `${x.missing.slice(0, 2).map((m) => m.name).join(", ")}${x.missing.length > 2 ? ` and ${n(x.missing.length - 2)} more` : ""}`, tone: "danger" as const, href: x.papersHref }] : []),
    ], beside),
  };
}

/** Handover: what is painted and still here (transformers: panels and meter boxes have no MTR). */
export function handoverStory(rows: readonly PaintedOrder[], toLog: number, orderHref: (mo: string) => string, logHref: string): PageStory {
  const pieces = rows.reduce((x, o) => x + o.pieces, 0), late = rows.filter((o) => o.daysLate !== null), oldest = Math.max(0, ...late.map((o) => o.daysLate!));
  return {
    question: { title: "What do I ask the next area to receive?", text: "Transformer pieces painted here and not on the MTR yet.", lit: TABLE },
    now: { title: rows.length ? `${some(pieces, "piece")} of ${some(rows.length, "order")} ${is(pieces)} painted and still here` : "Every painted piece is on the MTR", lit: TABLE, bars: [...rows].sort((a, b) => b.pieces - a.pieces).slice(0, 5).map((o, i) => ({ id: `${o.mo}|${i}`, label: o.mo, value: o.pieces, why: o.daysLate === null ? undefined : `${some(o.daysLate, "day")} late`, tone: o.daysLate === null ? undefined : "danger" })) },
    meaning: late.length ? { title: `${n(late.length)} of these orders ${is(late.length)} late, the oldest by ${some(oldest, "day")}`, text: "These pieces are done here; the rest of the order may not be.", lit: TABLE } : { title: rows.length ? "None of these orders is late" : "Nothing waits here for the next area", lit: TABLE },
    decide: decide("Ask for the late ones first", [
      ...rows.slice(0, 2).map((o, i) => ({ id: `${o.mo}|${i}`, figure: n(o.pieces), says: `Hand over ${o.mo}`, why: o.daysLate === null ? "Pieces painted, not late" : `Pieces painted, ${some(o.daysLate, "day")} late`, tone: o.daysLate === null ? undefined : "danger" as const, href: orderHref(o.mo) })),
      ...(toLog ? [{ id: "log", figure: n(toLog), says: "Write the closing log", why: "Finished and not on the closing log yet", tone: "warning" as const, href: logHref }] : []),
    ]),
  };
}

/** Report: whether the day's file can go out. */
export function reportStory(items: readonly ReadinessItem[], day: string): PageStory {
  const blocks = items.filter((i) => i.level === "blocked"), first = blocks[0] ?? items[0], aside = [".new-send"];
  return {
    question: { title: "Can the day's report go out?", text: "The sheet on the page and its Excel file show the same figures.", lit: [".new-report-sheet"] },
    now: { title: blocks.length ? `${some(blocks.length, "check")} ${blocks.length === 1 ? "blocks" : "block"} the report of ${day}` : items.length ? `Nothing blocks it, ${some(items.length, "warning")}` : `The report of ${day} is ready to send`, lit: aside },
    meaning: first ? { title: first.say?.title ?? first.source, text: first.say?.detail ?? first.what, lit: aside } : { title: "Nothing has to be put right first", lit: aside },
    decide: { ...decide(blocks.length ? "Put these right before it is sent" : "Look at these, then send it", [...blocks, ...items.filter((i) => i.level !== "blocked")].filter((i) => i.href).slice(0, 3).map((i, x) => ({ id: String(x), figure: "!", says: i.say?.go ?? "Look at it", why: i.say?.title ?? i.source, tone: i.level === "blocked" ? "danger" : "warning", href: i.href! })), aside) },
  };
}
