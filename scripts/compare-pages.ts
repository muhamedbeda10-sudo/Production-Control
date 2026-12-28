// The pages' figures against the engine's own feeds that the API and the reports read (D007), on the database the environment
// names. Reads only. By hand, when a page's feed changes, on a trial copy:
//   DATABASE_URL=… npm run compare:pages -- [--day YYYY-MM-DD] [--break]
// Every recorded day and the three lines: By order, By station, who to call, the late orders and Plans against the Orders board, and Today and Handover against theirs; on
// the newest day also the weekly plan, the delay notes and each open order's page. It prints "identical" or every figure
// that differs, by name (exit 1). --break adds one to a figure on purpose: it must be caught.
import { prisma } from "@/lib/db";
import { isoOf } from "@/lib/domain/dates";
import { PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import type { BoardRow } from "@/lib/domain/orderBoard";
import { filterWeeklyDays } from "@/lib/domain/weeklyPlanView";
import { notedOrders } from "@/lib/tracking/delays";
import { outsideGroups } from "@/lib/tracking/outsideGroups";
import { paintedNotOnMtr } from "@/lib/tracking/paintedNotOnMtr";
import { outsideOf } from "@/lib/tracking/rowPlaces";
import { COUNTED } from "@/lib/tracking/inputs";
import { delaysView } from "@/lib/server/delays";
import { getClosingWaits } from "@/lib/server/closeout";
import { handoverFeed } from "@/lib/server/handoverPage";
import { pageDay } from "@/lib/server/pageDay";
import { todayView } from "@/lib/server/today";
import { finishedOrders, workingOn } from "@/lib/server/ordersNow";
import { inSheets } from "@/lib/tracking/machineDays";
import { recordedPieces } from "@/lib/domain/rules/partNumbers";
import { outsideFeed, todayPage } from "@/lib/server/todayPage";
import { oneOrder } from "@/lib/server/oneOrder";
import { boardOfRun } from "@/lib/server/orderBoard";
import { orderPage } from "@/lib/server/orderPage";
import { lateList, ordersByOrder, ordersByStation } from "@/lib/server/ordersByStation";
import { ordersToCall } from "@/lib/server/ordersToCall";
import { monthPlans, weekPlan } from "@/lib/server/planViews";
import { plansOverview } from "@/lib/server/plansPage";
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
  const [list, stations, late] = await Promise.all([ordersByOrder(line, day, { withClosed: true, delivered: true }).then((x) => x?.feed), ordersByStation(line, day), lateList(day)]);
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
  // Orders by who to call (ADR 0141): every open order once, its figures the list's; the late are the one late list
  const calls = (await ordersToCall(day, [line]))!.feed.rows, due = list!.list.rows.filter((r) => r.held !== "closed" && r.required > 0);
  same(`${at} orders to call`, calls.map((r) => r.key).sort(), due.map((r) => `${line}|${keyOf(r)}`).sort());
  same(`${at} left on the orders to call`, sum(calls, (r) => r.left), sum(due, (r) => r.left));
  same(`${at} late orders to call`, [...new Set(calls.filter((r) => r.group === "late").map((r) => r.mo.toUpperCase()))].sort(), mine.filter((m) => due.some((r) => r.mo.toUpperCase() === m)));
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

/** The Plans page: its cards against the month plans, its types against the orders to call. */
async function plansOn(day: string) {
  const [page, plans, calls] = await Promise.all([plansOverview(day, PRODUCT_LINES), monthPlans(day), ordersToCall(day, PRODUCT_LINES)]), month = page!.roads[0].month;
  for (const r of page!.roads) for (const [k, mine] of [["planned", r.planned], ["left", r.left], ["made", r.done]] as const) same(`${day} ${r.line} the month's ${k}`, mine, plans!.find((p) => p.line === r.line && p.month === month)?.[k] ?? 0);
  for (const t of page!.types) {
    const open = calls!.feed.rows.filter((r) => r.line === t.line);
    same(`${day} ${t.line} what is left by type`, sum(t.rows, (r) => r.left), sum(open, (r) => r.left));
    same(`${day} ${t.line} the types a list of orders opens for`, t.rows.map((r) => r.kind).sort(), [...new Set(open.map((r) => r.type))].sort());
  }
}

/** Today and Handover: each line's figures, the machines, the work on no order and the pieces to give, against the records behind them. */
async function dayOn(day: string) {
  const d = await pageDay({ day }), [page, view, waits, now] = await Promise.all([
    todayPage(d, { lines: PRODUCT_LINES, records: true, floor: true }), todayView(day, "full"), getClosingWaits(), handoverFeed(day),
  ]);
  for (const l of page!.lines) {
    const old = view!.lines.find((x) => x.line === l.line)!;
    for (const k of ["made", "target", "piles", "trend"] as const) same(`${day} ${l.line} today's ${k}`, l[k], old[k]);
  }
  // each machine's day and night are its own rows of the day, and together the pieces beside its usual day
  const rows = [...page!.feed.entries, ...page!.feed.extra].filter((e) => !e.voided), made = page!.machines.filter((m) => m.state !== "none");
  for (const m of made) same(`${day} ${m.machine} day and night`, (m.day ?? 0) + (m.night ?? 0), m.pieces ?? 0);
  same(`${day} every row stands on a machine or a station`, made.length > 0, rows.length > 0);
  // Orders › Working now and Finished: every piece of the day's papers stands on an order or is said to be on none
  const [worked, finished] = await Promise.all([workingOn(day, PRODUCT_LINES), finishedOrders(day, PRODUCT_LINES)]), run = (await engineTracker(day))!;
  same(`${day} worked on, pieces`, sum(worked!.rows, (r) => r.pieces) + sum(worked!.off, (o) => o.pieces), sum(rows.filter((e) => e.extra === undefined || !inSheets(e)), (e) => (e.extra === undefined ? recordedPieces(e) : null) ?? e.qty ?? 0));
  for (const line of PRODUCT_LINES) same(`${day} ${line} finished orders`, finished!.rows.filter((r) => r.line === line).length, boardOfRun(run, line, day, true).board.rows.filter((r) => r.required > 0 && r.left <= 0).length);
  const outside = await outsideFeed(day, day);
  same(`${day} outside the orders, rows`, sum(outsideGroups(outside), (g) => g.rows.length), rows.filter((e) => outsideOf(e) !== null).length);
  same(`${day} outside the orders, pieces over`, sum(outside.filter((r) => r.kind === "beyond"), (r) => r.n), sum(page!.feed.entries.filter((e) => !e.voided), (e) => e.went?.outside ?? 0));
  const painted = paintedNotOnMtr(run.tr, () => null);
  same(`${day} to give, orders`, now.painted?.length, painted.length);
  same(`${day} to give, pieces`, sum(now.painted ?? [], (o) => o.pieces), sum(painted, (o) => o.pieces));
  same(`${day} to log`, now.toLog, waits.filter((w) => w.waiting > 0));
}

async function main() {
  const all = ((await recordedDays()) ?? []).map(isoOf), days = only ? [only] : all;
  newest = all[0];
  for (const day of days) {
    const was = wrong.length;
    for (const line of PRODUCT_LINES) await lineOn(line, day);
    await dayOn(day);
    await plansOn(day);
    if (day === newest) await newestOnly(day);
    console.log(`${day}: ${wrong.length === was ? "identical" : `${wrong.length - was} differ`}`);
  }
  for (const a of agreed) console.log(`  agreed, ${a}`);
  for (const w of wrong) console.log(`  ${w}`);
  console.log(`${days.length} days, ${checked} figures: ${wrong.length ? `${wrong.length} differ` : "identical"}`);
  process.exit(wrong.length ? 1 : 0);
}
void main();
