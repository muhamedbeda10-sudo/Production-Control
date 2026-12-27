import "server-only";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { factoryDayISO, isoOf, serialOf } from "@/lib/domain/dates";
import { isProductLine, screenLineOf, type ProductLine } from "@/lib/domain/lines";
import { routingOf, routingLines } from "@/lib/domain/rules/routing";
import { targetRowOn } from "@/lib/domain/rules/targets";
import { isShotBlastStage } from "@/lib/domain/terms";
import { cellText } from "@/lib/tracking/cells";
import { isOff, logLines, weekCompsOf, type TrackOutput } from "@/lib/tracking/engine";
import { targetRows } from "@/lib/tracking/plantSettings";
import {
  PACE_DAYS, accuracySummaryOf, bottlenecksOf, componentFinishesOf, finishRowsOf, forecastChecksOf, lateComponentsOf, finishedOf, spentDay,
  type FlowFact, type FlowOrder, type FlowRules,
} from "@/lib/tracking/componentFlow";
import { endKey, orderEnds, type OrderEnd } from "@/lib/domain/orderEnd";
import { factStageFlow } from "./facts";
import { oncePerInputs } from "./perInputs";
import { paperDay, recordedDays, reportFor } from "./tracking";

// The component flow's reads (#1109, ADR 0125): the stored facts of the days a view needs, the run of its day for the
// orders (plan rank, open, due day) and the plant's settings (Routing, days off, targets), handed to the pure rules in
// lib/tracking/componentFlow.ts. The report sources, the API tools and the morning alert read these.

/** Calendar days of facts read before a day: the line's last PACE_DAYS recorded days with room for days off. */
const HISTORY_DAYS = PACE_DAYS * 3 + 10;
const lc = (s: string) => s.trim().toLowerCase();

/** The run of a recorded day (the newest when none is asked) with the rules the flow reads beside the facts. */
async function flowRun(day?: string | null) {
  const rep = await reportFor(day ?? null, "full");
  // a day asked that is not recorded has no facts: nothing, never another day's queues under its date
  if (!rep?.out.result || rep.rd === null || (day && isoOf(rep.rd) !== day)) return null;
  const settings = rep.inp.settings, routing = routingOf(settings.routing), targets = targetRows(settings.targets);
  const rules: FlowRules = {
    finishOf: (line, component) => routing.finishOf(line, component),
    isOff: (d) => isOff(d, settings.offDays),
    // a component's own target only: the line's target is a whole unit a day, no pace of one component's stage
    targetOf: (line, component, stage, d) => {
      for (const l of routingLines(line)) {
        const r = targetRowOn(targets, { line: l, component, stage }, isoOf(d));
        if (r?.component && r.perDay) return r.perDay;
      }
      return null;
    },
    // each shot blast paper of a core frame, in units
    blasted: logLines(rep.inp.log).flatMap((r) => (isShotBlastStage(cellText(r.stage)) && lc(cellText(r.part)) === "core" && !cellText(r.partsNo) && typeof r.date === "number" && typeof r.qty === "number" ? [{ day: Math.floor(r.date), qty: r.qty }] : [])),
  };
  return { out: rep.out, inp: rep.inp, rd: rep.rd, rules, orderOf: ordersOf(rep.out) };
}

/** The run's orders by key: open = planned, not Completed, not marked Finished on the plan. */
function ordersOf(out: TrackOutput): (key: string) => FlowOrder & { due: number | null; line: string } | null {
  const by = new Map(out.result.orders.map((o) => [String(o.key), {
    rank: o.rank, open: o.plannedQty > 0 && o.status !== "Completed" && o.planStatus !== "Finished", due: o.dueDay ?? null, line: o.tab,
  }]));
  return (k) => by.get(k) ?? null;
}

/** The stored facts from `from` to `to` (ISO) as the flow reads them. */
async function factsBetween(from: string, to: string): Promise<FlowFact[]> {
  return (await factStageFlow(from, to)).flatMap((r) => {
    const day = serialOf(r.day.toISOString().slice(0, 10));
    if (day === null || !isProductLine(r.line)) return [];
    return [{ day, line: r.line as ProductLine, orderKey: r.orderKey, mo: r.mo, status: r.status, planned: r.planned, component: r.component, stage: r.stage, plan: r.plan, done: r.done, made: r.madeDay + r.madeNight }];
  });
}

/** The bottlenecks of a recorded day (the newest when none is asked). */
export const bottlenecksView = oncePerInputs(bottlenecks);
async function bottlenecks(day?: string | null) {
  const run = await flowRun(day);
  if (!run) return null;
  const iso = isoOf(run.rd), facts = await factsBetween(addDaysISO(iso, -HISTORY_DAYS), iso);
  return { asOf: iso, rows: bottlenecksOf(facts, run.rd, run.rules, (k) => run.orderOf(k)?.open ?? false) };
}

async function spentOn(rd: number): Promise<number> {
  return spentDay(rd, (await recordedDays())?.[0] ?? null, serialOf(factoryDayISO(new Date())));
}

/** Every open MO's components with the day each finishes at the pace and its due day: TR a component's last oven day on
 *  the weekly sheet in force (else the order's due day), LV / MB the order's (its plan month's end). `ends` = each one
 *  whole, by `endOfKey`. */
export const componentFinishView = oncePerInputs(componentFinish);
export const endOfKey = (line: ProductLine, mo: string, component: string) => `${endKey(line, mo)}|${lc(component)}`;
async function componentFinish(day?: string | null) {
  const run = await flowRun(day);
  if (!run) return null;
  const iso = isoOf(run.rd), facts = await factsBetween(addDaysISO(iso, -HISTORY_DAYS), iso), spent = await spentOn(run.rd);
  const week = new Map(weekCompsOf(run.out).map((w) => [`${String(w.key)}\u0000${lc(w.component)}`, w.due]));
  const dueOf = (key: string, component: string) => week.get(`${key}\u0000${lc(component)}`) ?? run.orderOf(key)?.due ?? null;
  const finishes = componentFinishesOf(facts, run.rd, run.rules, run.orderOf, undefined, spent), rows = finishRowsOf(finishes, dueOf, run.rules.isOff);
  return { asOf: iso, spent, isOff: run.rules.isOff, paceDays: PACE_DAYS, rows, ends: new Map(finishes.map((f) => [endOfKey(f.line, f.mo, f.component), f])), papersTo: run.rd, inp: run.inp,
    /** Every order the plans hold, open or not, by `endKey`. */ planned: new Set(run.out.result.orders.flatMap((o) => { const line = screenLineOf(o.tab); return o.plannedQty > 0 && line ? [endKey(line, o.mo)] : []; })),
    /** Every component an order holds with nothing left of it, by `endOfKey`. */ finished: new Set(finishedOf(facts, run.rd, run.rules).map((r) => endOfKey(r.line, r.mo, r.component))) };
}

/** The one expected finish of every open order (R035) as of a page's day: what every page, card and sheet says. */
export const orderEndsView = oncePerInputs(async (day: string): Promise<Map<string, OrderEnd>> =>
  orderEnds((await componentFinishView(await paperDay(day)))?.rows ?? []));

/** How long a page waits for the expected finishes: kept per change of the inputs, they are there at once. After a write
 *  the stored facts they read may be built again: the page then opens without them and fills them in. */
const FINISH_WAIT_MS = 200;
/** What is ready in that time, else null. */
export const soonEnough = <T,>(read: Promise<T>): Promise<T | null> => Promise.race([read, new Promise<null>((r) => setTimeout(() => r(null), FINISH_WAIT_MS))]);

/** The components projected after their due day, per line, for the morning alert (the newest recorded day). */
export async function lateComponentsView() {
  const v = await componentFinishView(null);
  return v ? lateComponentsOf(v.rows, serialOf(v.asOf)!) : null;
}

/** The longest period the accuracy reads at once (as the facts' period sources: each day it reads may be built first). */
const ACCURACY_MAX_DAYS = 31;

/** The forecasts of the components that finished from `from` to `to` (ISO; at most ACCURACY_MAX_DAYS, its last days),
 *  each as made 3 and 7 working days before, and their sums per line x component x horizon. The run is the newest
 *  recorded day (the plan ranks). */
export async function forecastAccuracyView(asked: string, to: string) {
  const from = asked < addDaysISO(to, -(ACCURACY_MAX_DAYS - 1)) ? addDaysISO(to, -(ACCURACY_MAX_DAYS - 1)) : asked;
  const run = await flowRun(null);
  const f = serialOf(from), t = serialOf(to);
  if (!run || f === null || t === null) return null;
  const facts = await factsBetween(addDaysISO(from, -HISTORY_DAYS), to);
  const checks = forecastChecksOf(facts, f, t, run.rules, run.orderOf);
  return { from, to, checks, summary: accuracySummaryOf(checks) };
}
