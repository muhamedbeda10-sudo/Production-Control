// The pages' figures against the engine's own feeds that the API and the reports read (D007), on the database the environment
// names. Reads only. By hand, when a page's feed changes, on a trial copy:
//   DATABASE_URL=… npm run compare:pages -- [--day YYYY-MM-DD] [--break]
// Every recorded day and the three lines: By order, By station, the late orders and Plans against the Orders board, Today and Handover against theirs, and the
// Dashboard against Today, Orders, Records and the report's own reads; on
// the newest day also the weekly plan, the delay notes and each open order's page. It prints "identical" or every figure
// that differs, by name (exit 1). --break adds one to a figure on purpose: it must be caught.
import { prisma } from "@/lib/db";
import { isoOf } from "@/lib/domain/dates";
import { PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import type { BoardRow } from "@/lib/domain/orderBoard";
import { filterWeeklyDays } from "@/lib/domain/weeklyPlanView";
import { notedOrders } from "@/lib/tracking/delays";
import { COUNTED } from "@/lib/tracking/inputs";
import { dashboardDays, dashboardPlan } from "@/lib/server/dashboardPage";
import { dashboardTrendOf } from "@/lib/server/dashboardTrend";
import { shiftFacts } from "@/lib/server/facts";
import { machineFeed, stopsFeed } from "@/lib/server/recordsPage";
import { bottlenecksView } from "@/lib/server/componentFlow";
import { daysBetweenISO, monthTitle } from "@/lib/domain/dateSlicer";
import { DOWNTIME_REASONS } from "@/lib/domain/downtime";
import { delaysView } from "@/lib/server/delays";
import { handoverOf } from "@/lib/server/handover";
import { handoverFeed } from "@/lib/server/handoverPage";
import { pageDay } from "@/lib/server/pageDay";
import { daySteps, todayView } from "@/lib/server/today";
import { todayPage } from "@/lib/server/todayPage";
import { formatFigure } from "@/lib/domain/format";
import { oneOrder } from "@/lib/server/oneOrder";
import { boardOfRun } from "@/lib/server/orderBoard";
import { orderPage } from "@/lib/server/orderPage";
import { lateList, ordersByOrder, ordersByStation } from "@/lib/server/ordersByStation";
import { monthPlans, weekPlan } from "@/lib/server/planViews";
import { engineTracker, engineWeekly, recordedDays } from "@/lib/server/tracking";

const args = process.argv.slice(2), only = args.includes("--day") ? args[args.indexOf("--day") + 1] : null;
let broken = args.includes("--break"), checked = 0;
const wrong: string[] = [], agreed: string[] = [];
let newest = "";
/** One figure of the new page against today's. */
function same(name: string, now: unknown, before: unknown) {
  checked++;
  const mine = broken && typeof now === "number" ? now + 1 : now;
  if (typeof now === "number") broken = false;
  if (JSON.stringify(mine) !== JSON.stringify(before)) wrong.push(`${name}: new ${JSON.stringify(mine)}, today's ${JSON.stringify(before)}`);
}
const sum = <T,>(rows: readonly T[], of: (r: T) => number) => rows.reduce((n, r) => n + of(r), 0);
const keyOf = (r: Pick<BoardRow, "mo" | "months" | "bom">) => `${r.mo}|${r.months[0] ?? ""}|${r.bom}`;
const stationOf = (stage: string) => (stage === "Punching" ? "Cut" : stage);

/** What each stage of today's board could take: what the stage before has done and it has not. */
function readyAt(rows: readonly BoardRow[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) for (const c of Object.values(r.cells)) c.segments.forEach((s, i) => {
    const ready = (i ? c.segments[i - 1].done : c.need) - s.done;
    if (ready > 0) out[stationOf(s.stage)] = (out[stationOf(s.stage)] ?? 0) + ready;
  });
  return out;
}

async function lineOn(line: ProductLine, day: string) {
  const run = (await engineTracker(day))!, at = `${day} ${line}`;
  const before = boardOfRun(run, line, day, true).board.rows, open = boardOfRun(run, line, day).board.rows;
  const [list, stations, late] = await Promise.all([ordersByOrder(line, day, { withClosed: true, delivered: true }), ordersByStation(line, day), lateList(day)]);
  // By order: each order's figures, and where it is held
  const rows = new Map(list!.list.rows.map((r) => [keyOf(r), r]));
  same(`${at} orders`, rows.size, new Set(before.map(keyOf)).size);
  for (const r of before) {
    const n = rows.get(keyOf(r));
    for (const k of ["required", "made", "left", "held", "heldPart", "due", "status"] as const) same(`${at} ${r.mo} ${k}`, n?.[k], r[k]);
    same(`${at} ${r.mo} stages`, n && Object.values(n.cells).map((c) => c.segments.map((s) => s.done)), Object.values(r.cells).map((c) => c.segments.map((s) => s.done)));
  }
  // By station: the pieces each one can take. Fins are made from their first step here, and stand outside the sum
  const ready = readyAt(open.filter((r) => r.held !== "closed"));
  for (const s of stations!.list.stations) same(`${at} ready at ${s.station}`, s.ready, ready[s.station] ?? 0);
  // the one late list against the orders today's board says are late. Agreed (Beda 23-12, R009): late is as of the day on
  // the page, off that day's own run, where today's page on the newest day reads what came after it too (a later MTR)
  const mine = late!.filter((o) => o.line === line).map((o) => o.mo.toUpperCase()).sort(), was = [...new Set(before.filter((r) => r.late).map((r) => r.mo.toUpperCase()))].sort();
  const more = mine.filter((m) => !was.includes(m));
  if (more.length && day === newest) agreed.push(`${at}: ${more.length} late that day and not to date: ${more.join(", ")}`);
  same(`${at} late orders`, day === newest ? mine.filter((m) => was.includes(m)) : mine, was);
  // Plans: the month plans together hold what the orders hold
  const plans = (await monthPlans(day))!.filter((p) => p.line === line), planned = before.filter((r) => r.required > 0);
  for (const k of ["planned", "left"] as const) same(`${at} plans ${k}`, sum(plans, (p) => p[k]), sum(planned, (r) => (k === "planned" ? r.required : Math.max(0, r.left))));
}

async function newestOnly(day: string) {
  const [first, weeks] = await Promise.all([engineWeekly(null, day), weekPlan(null, day)]);
  for (const w of first?.planNos ?? []) {
    const [before, now] = await Promise.all([engineWeekly(w, day), weekPlan(w, day)]);
    same(`week ${w}`, now?.plan.days, before?.days);
    same(`week ${w} rows shown`, sum(filterWeeklyDays(now!.plan.days, {}, "finish"), (d) => d.rows.length), sum(before!.days, (d) => d.rows.length));
  }
  same("the week in work", weeks?.plan.planNo, first?.currentPlanNo);
  const notes = await prisma.trackRow.count({ where: { ...COUNTED, tab: "mof", voidedAt: null } }), view = await delaysView();
  same("delay notes reached", sum(notedOrders(view.rows, ""), (o) => o.notes.length), notes);
  for (const line of PRODUCT_LINES) for (const r of boardOfRun((await engineTracker(day))!, line, day).board.rows.filter((x) => x.held !== "closed")) {
    const [read, one] = await Promise.all([orderPage(line, { mo: r.mo }, day, { closeout: true }), oneOrder(line, { mo: r.mo }, day)]), page = read?.page;
    const all = boardOfRun((await engineTracker(day))!, line, day, true).board.rows.filter((x) => x.mo === r.mo);
    same(`${day} ${line} ${r.mo} its page, ordered`, page?.figures.ordered, sum(all, (x) => x.required));
    same(`${day} ${line} ${r.mo} its page, left`, page?.figures.left, sum(all, (x) => Math.max(0, x.left)));
    same(`${day} ${line} ${r.mo} its page, needs`, page?.one?.needs, one?.needs);
  }
}

/** Today and Handover: the steps, each line's figures and the pieces to give, against today's pages and the Orders page. */
async function dayOn(day: string) {
  const d = await pageDay({ day }), [page, steps, view, was, now] = await Promise.all([
    todayPage(d, { lines: PRODUCT_LINES, records: true, floor: true }), daySteps(day, "full"), todayView(day, "full"), handoverOf(d), handoverFeed(day),
  ]);
  same(`${day} the steps`, page?.steps, steps);
  for (const l of page!.lines) {
    const old = view!.lines.find((x) => x.line === l.line)!, orders = await ordersByOrder(l.line, day, { withClosed: true, delivered: true });
    for (const k of ["made", "target", "piles"] as const) same(`${day} ${l.line} today's ${k}`, l.finished[k], old[k]);
    for (const [k, of] of [["planned", "required"], ["made", "made"], ["left", "left"]] as const) same(`${day} ${l.line} the line, ${k}`, l[k], sum(orders!.list.rows, (r) => r[of]));
    same(`${day} ${l.line} the types' open orders`, sum(l.kinds, (k) => k.orders), orders!.list.rows.filter((r) => r.required > 0 && r.held !== "closed").length);
    same(`${day} ${l.line} the types' late orders`, sum(l.kinds, (k) => k.late), l.late);
  }
  same(`${day} pieces waiting add up`, page!.rows.find((r) => r.kind === "waiting")?.much ?? "0 pieces", `${formatFigure(sum(page!.waiting, (w) => w.pieces))} pieces`);
  same(`${day} to give, orders`, now.painted?.length, was.painted?.length);
  same(`${day} to give, pieces`, sum(now.painted ?? [], (o) => o.pieces), sum(was.painted ?? [], (o) => o.pieces));
  same(`${day} to log`, now.toLog, was.toLog);
}

/** The days from the first one ever recorded to the page's. */
const recordedDaysOf = (d: { day: string; days: string[] }) => daysBetweenISO(d.days.at(-1)!, d.day) + 1;

/** The Dashboard: its plans against the month plans of Orders, its last point against the day's own facts, its days against
 *  the page or report each opens. */
async function dashboardOn(day: string) {
  const d = await pageDay({ day }), all = { lines: PRODUCT_LINES, records: true, floor: true }, month = monthTitle(day);
  const [plan, days, plans, trend, facts, late, machines, flow, stops] = await Promise.all([
    dashboardPlan(d, all), dashboardDays(d, "month", all), monthPlans(day), dashboardTrendOf(day, Math.min(Number(day.slice(8)), recordedDaysOf(d))), shiftFacts(day, ""), lateList(day), machineFeed(day, false), bottlenecksView(day),
    day === newest ? stopsFeed(`${day.slice(0, 8)}01`, day) : null,
  ]);
  const at = days!.days.indexOf(day);
  for (const line of PRODUCT_LINES) {
    const r = plan!.roads.find((x) => x.line === line)!, p = plans!.find((x) => x.line === line && x.month === month);
    same(`${day} ${line} the Dashboard's plan, planned`, r.planned, p?.planned ?? 0);
    same(`${day} ${line} the Dashboard's plan, left`, r.left, p?.left ?? 0);
    same(`${day} ${line} the Dashboard's units a day`, days!.trend.find((t) => t.line === line)?.points, trend!.find((t) => t.line === line)?.points);
    same(`${day} ${line} the Dashboard's late orders`, days!.late.find((l) => l.line === line)?.values[at] ?? 0, late!.filter((o) => o.line === line).length);
    const to = flow!.rows.filter((q) => q.line === line && q.daysToClear !== null).map((q) => q.daysToClear!);
    same(`${day} ${line} the Dashboard's longest queue`, Math.max(0, ...plan!.queues.filter((q) => q.line === line).map((q) => q.days ?? 0)), Math.max(0, ...to));
  }
  for (const q of plan!.queues) same(`${day} ${q.label}, components waiting`, q.waiting, (await ordersByStation(q.line, day))!.list.stations.find((s) => s.station === q.station)?.ready);
  const share = new Map(facts!.depts.map((x) => [`${x.group === "TX" ? "TR" : x.group}|${x.dept}`, x.achieved === null ? null : Math.round(x.achieved * 100)]));
  for (const r of days!.depts) if (r.values[at] !== null) same(`${day} ${r.label}, percent of the target`, r.values[at], share.get(`${r.line}|${r.dept}`));
  for (const m of machines) same(`${day} ${m.machine}, pieces`, days!.machines.find((x) => x.machine === m.machine)?.pieces[at] ?? null, m.days.at(-1)!.pieces);
  if (stops) {
    const planned = new Set<string>(DOWNTIME_REASONS.filter((r) => r.planned).map((r) => r.code)), hours = sum(stops.rows.filter((r) => !planned.has(r.reasonCode ?? "")), (r) => r.dayHours ?? 0);
    same("the hours the machines stood in the month", Math.round(sum(days!.machines, (m) => m.stood)), Math.round(hours));
  }
}

async function main() {
  const all = ((await recordedDays()) ?? []).map(isoOf), days = only ? [only] : all;
  newest = all[0];
  for (const day of days) {
    const was = wrong.length;
    for (const line of PRODUCT_LINES) await lineOn(line, day);
    await dayOn(day);
    await dashboardOn(day);
    if (day === newest) await newestOnly(day);
    console.log(`${day}: ${wrong.length === was ? "identical" : `${wrong.length - was} differ`}`);
  }
  for (const a of agreed) console.log(`  agreed, ${a}`);
  for (const w of wrong) console.log(`  ${w}`);
  console.log(`${days.length} days, ${checked} figures: ${wrong.length ? `${wrong.length} differ` : "identical"}`);
  process.exit(wrong.length ? 1 : 0);
}
void main();
