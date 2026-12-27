// The flow of each component through its stages (#1109, ADR 0125, Beda 16-12): where work waits between stages (the
// bottleneck), the day each open MO's component finishes at the floor's own pace (not the line target), and how far
// those forecasts were from the day it really finished. Read over the stored facts (each recorded day's engine figures
// per MO x component x stage, lib/tracking/facts.ts) and the run's orders (plan rank, due day); a component's stages and
// its finish step are the Routing's (`finishOf`). No engine figure is changed here. Pure.
import { isoOf } from "@/lib/domain/dates";
import { orderHref } from "@/lib/domain/links";
import { howSure } from "@/lib/domain/rules/queues";
import { RECORD_STAGES } from "@/lib/domain/rules/routing";
import { PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import { emptyByLine, lineTables, type ByLine } from "./watchList";

/** The line's last recorded days a pace is the mean of (Beda 16-12: ten; a day with no paper of the line is no day). */
export const PACE_DAYS = 10;
/** The forecasts the accuracy judges: made this many working days before the component finished. */
export const ACCURACY_HORIZONS = [3, 7] as const;

/** One stored fact: an MO x component x stage on a recorded day (serial). Stage '' = done at every stage. */
export interface FlowFact {
  day: number; line: ProductLine; orderKey: string; mo: string; status: string; planned: number;
  component: string; stage: string; plan: number; done: number; made: number;
}

/** What the flow reads beside the facts. */
export interface FlowRules {
  /** The plan stage a component is finished at (Routing); '' = not made here. */
  finishOf: (line: ProductLine, component: string) => string;
  /** A serial day the plant is off. */
  isOff: (day: number) => boolean;
  /** The component's target a day at a stage on a day (Factory settings › Targets), null when none: the pace when the
   *  papers give none (Beda 16-12: marked "by target"). */
  targetOf?: (line: ProductLine, component: string, stage: string, day: number) => number | null;
}

/** An order as the run gives it: its plan rank (its place in the line's queue), whether it is open, its due day. */
export interface FlowOrder { rank: number; open: boolean }

const lc = (s: string) => s.trim().toLowerCase();
const stageRank = (s: string) => { const k = RECORD_STAGES.indexOf(s); return k < 0 ? RECORD_STAGES.length : k; };
const paceKey = (line: string, component: string, stage: string) => `${line}\u0000${lc(component)}\u0000${lc(stage)}`;
const compKey = (orderKey: string, component: string) => `${orderKey}\u0000${lc(component)}`;

// ---------- working days ----------

/** The working day `n` working days after `day` (n = 0: the day itself). */
export function workdayAfter(day: number, n: number, isOff: FlowRules["isOff"]): number {
  let d = day, left = n;
  while (left > 0) { d++; if (!isOff(d)) left--; }
  return d;
}
/** The working day `n` working days before `day`. */
function workdayBefore(day: number, n: number, isOff: FlowRules["isOff"]): number {
  let d = day, left = n;
  while (left > 0) { d--; if (!isOff(d)) left--; }
  return d;
}
/** Working days from `a` to `b` (negative when b is before a). */
export function workdaysBetween(a: number, b: number, isOff: FlowRules["isOff"]): number {
  if (a === b) return 0;
  const [lo, hi, sign] = a < b ? [a, b, 1] : [b, a, -1];
  let n = 0;
  for (let d = lo + 1; d <= hi; d++) if (!isOff(d)) n++;
  return n * sign;
}

// ---------- a component's route on a day ----------

/** A stage of a component's route up to its finish step, with whole units done to date. */
export interface RouteStage { stage: string; plan: number; done: number; left: number }
/** An MO's component on a day: its stages to the finish step in route order; done = finished at the finish step. */
export interface ComponentRoute {
  line: ProductLine; orderKey: string; mo: string; status: string; planned: number; component: string;
  done: boolean; stages: RouteStage[];
  /** TR: the MTR after the finish step (Delivery = supplied to Area 2), where a finished component waits to go on. */
  mtr: RouteStage | null;
}

/** The facts of one day as components (a component not made here, finish '', is left out). The stages after the finish
 *  step (Delivery: LV / MB never record it, TR's is the MTR) are not the component's flow. */
export function routesOf(facts: readonly FlowFact[], rules: Pick<FlowRules, "finishOf">): ComponentRoute[] {
  const by = new Map<string, ComponentRoute & { raw: FlowFact[] }>();
  for (const f of facts) {
    const k = compKey(f.orderKey, f.component);
    const r = by.get(k) ?? { line: f.line, orderKey: f.orderKey, mo: f.mo, status: f.status, planned: f.planned, component: f.component, done: false, stages: [], mtr: null, raw: [] };
    r.raw.push(f);
    by.set(k, r);
  }
  const out: ComponentRoute[] = [];
  for (const r of by.values()) {
    const finish = rules.finishOf(r.line, r.component);
    if (finish === "") continue;
    const { raw, ...route } = r;
    if (raw.some((f) => f.stage === "")) { out.push({ ...route, done: true, stages: [] }); continue; }
    const sorted = [...raw].sort((a, b) => stageRank(a.stage) - stageRank(b.stage));
    const at = sorted.findIndex((f) => lc(f.stage) === lc(finish));
    const upTo = at >= 0 ? sorted.slice(0, at + 1) : sorted.filter((f) => f.stage !== "Delivery");
    const own = (f: FlowFact): RouteStage => ({ stage: f.stage, plan: f.plan, done: Math.min(f.done, f.plan), left: Math.max(f.plan - f.done, 0) });
    const stages = upTo.map(own), last = stages[stages.length - 1];
    const mtr = r.line === "TR" && at >= 0 ? sorted.find((f) => f.stage === "Delivery") : undefined;
    out.push({ ...route, done: !last || last.left <= 0, stages, mtr: mtr ? own(mtr) : null });
  }
  return out;
}

// ---------- the pace ----------

/** A stage's pace for a component: units a day, the days it is the mean of, and whether it is the target's. */
export interface Pace { perDay: number; days: number; byTarget: boolean }

/** What each MO's component made at each stage a day. A component done at every stage on a day is one fact (stage '')
 *  whose stages' own output that day is not kept: it is read off the day before (each stage's plan less what it had
 *  done), so the day it finishes still counts in the pace. The rows the facts do keep of that day (#1141) are read first:
 *  what they say is counted once. */
export interface Made { day: number; line: ProductLine; orderKey: string; component: string; stage: string; made: number }
function madeOf(history: readonly FlowFact[]): Made[] {
  const out: Made[] = [], had = new Map<string, Map<string, { plan: number; done: number }>>();
  for (const f of [...history].sort((a, b) => a.day - b.day || Number(a.stage === "") - Number(b.stage === ""))) {
    const k = compKey(f.orderKey, f.component), stages = had.get(k) ?? had.set(k, new Map()).get(k)!;
    if (f.stage !== "") {
      if (f.made > 0) out.push({ day: f.day, line: f.line, orderKey: f.orderKey, component: f.component, stage: f.stage, made: f.made });
      stages.set(f.stage, { plan: f.plan, done: f.done });
      continue;
    }
    for (const [stage, s] of stages) {
      if (s.done < s.plan) out.push({ day: f.day, line: f.line, orderKey: f.orderKey, component: f.component, stage, made: s.plan - s.done });
      stages.set(stage, { plan: s.plan, done: s.plan });
    }
  }
  return out;
}

/** Each line's last PACE_DAYS recorded days up to `day`. */
function paceWindows(day: number, made: readonly Made[]): Map<ProductLine, Set<number>> {
  const days = new Map<ProductLine, Set<number>>();
  for (const m of made) if (m.day <= day) (days.get(m.line) ?? days.set(m.line, new Set()).get(m.line)!).add(m.day);
  return new Map([...days].map(([l, d]) => [l, new Set([...d].sort((a, b) => b - a).slice(0, PACE_DAYS))]));
}

/** The core frame's shot blast a day, off its papers over the same days: its last station, which the facts keep no made of
 *  (its painting column only follows). null = no paper of it. `papers` = each shot blast paper of a core frame, in units. */
export function corePace(history: readonly FlowFact[], day: number, papers: readonly { day: number; qty: number }[]): number | null {
  const window = paceWindows(day, madeOf(history)).get("TR");
  const n = window ? papers.reduce((t, p) => t + (window.has(p.day) ? p.qty : 0), 0) : 0;
  return n > 0 ? n / window!.size : null;
}

/** The pace of every line x component x stage on `day`: what it made over its line's last PACE_DAYS recorded days (a
 *  day its facts made something), a day (a stage that made nothing on one of them counts that day as 0). */
export function pacesOf(history: readonly FlowFact[], day: number, made: readonly Made[] = madeOf(history)): Map<string, Pace> {
  const window = paceWindows(day, made);
  const sum = new Map<string, number>();
  for (const m of made) {
    if (!window.get(m.line)?.has(m.day)) continue;
    const k = paceKey(m.line, m.component, m.stage);
    sum.set(k, (sum.get(k) ?? 0) + m.made);
  }
  const out = new Map<string, Pace>();
  for (const [k, n] of sum) {
    const d = window.get(k.split("\u0000")[0] as ProductLine)!.size;
    out.set(k, { perDay: n / d, days: d, byTarget: false });
  }
  return out;
}

/** The pace a stage is judged on: the papers', else the component's target (marked), else none. */
export function paceAt(paces: ReadonlyMap<string, Pace>, rules: FlowRules, line: ProductLine, component: string, stage: string, day: number): Pace | null {
  const p = paces.get(paceKey(line, component, stage));
  if (p && p.perDay > 0) return p;
  const t = rules.targetOf?.(line, component, stage, day) ?? null;
  return t && t > 0 ? { perDay: t, days: 0, byTarget: true } : null;
}

// ---------- the bottleneck ----------

/** Units waiting before a stage of a line's component (done at the stage before, not at it), over the open MOs. TR's
 *  last step is the MTR: finished, not supplied yet. */
export interface Bottleneck {
  line: ProductLine; component: string; stage: string; from: string;
  /** The step in the floor's words: "Welding → Painting", "Painting → MTR". */
  step: string;
  /** The step's place on the route (to order the steps left to right). */
  stepOrder: number;
  /** Units waiting, the MOs they are on ("MO 12, MO 3"), the stage's pace and the working days the queue takes at it. */
  waiting: number; mos: number; mosList: string; pace: number | null; byTarget: boolean;
  /** Working days the queue takes at the pace; null where the stage has papers of the component on too few of the line's
   *  last recorded days (R023, `howSure`), whatever the pace. */
  daysToClear: number | null;
  /** The recorded days it made the component on, of the `ofDays` the pace is the mean of. */
  paperDays: number; ofDays: number;
  /** The last recorded day the stage made the component (any MO), and the oldest last move among the MOs waiting
   *  (null: none since the facts begin). */
  lastMoved: string | null; stalledSince: string | null;
  /** The component's step that takes longest to clear at its pace (its bottleneck; a step with no pace is not ranked). */
  worst: boolean;
}

/** The bottlenecks on `day` (the facts of the day and the days before), each line x component x stage with units
 *  waiting; `open(orderKey)` = the order is open (the run's). */
export function bottlenecksOf(history: readonly FlowFact[], day: number, rules: FlowRules, open: (orderKey: string) => boolean): Bottleneck[] {
  const today = history.filter((f) => f.day === day);
  const made = madeOf(history), paces = pacesOf(history, day, made);
  const moved = new Map<string, number>(), movedAny = new Map<string, number>();
  for (const f of made) {
    if (f.day > day) continue;
    const k = `${compKey(f.orderKey, f.component)}\u0000${lc(f.stage)}`, a = paceKey(f.line, f.component, f.stage);
    if (f.day > (moved.get(k) ?? -Infinity)) moved.set(k, f.day);
    if (f.day > (movedAny.get(a) ?? -Infinity)) movedAny.set(a, f.day);
  }
  const window = paceWindows(day, made), papers = new Map<string, Set<number>>();
  for (const m of made) if (window.get(m.line)?.has(m.day)) { const k = paceKey(m.line, m.component, m.stage); (papers.get(k) ?? papers.set(k, new Set()).get(k)!).add(m.day); }
  const groups = new Map<string, { line: ProductLine; component: string; stage: string; from: string; waiting: number; on: { mo: string; n: number; last: number | null }[] }>();
  for (const r of routesOf(today, rules)) {
    if (!open(r.orderKey)) continue;
    const steps = r.mtr ? [...r.stages, r.mtr] : r.stages;
    steps.forEach((s, i) => {
      if (i === 0) return;
      const n = Math.max(steps[i - 1].done - s.done, 0);
      if (n <= 0) return;
      const k = paceKey(r.line, r.component, s.stage);
      const g = groups.get(k) ?? { line: r.line, component: r.component, stage: s.stage, from: steps[i - 1].stage, waiting: 0, on: [] };
      g.waiting += n;
      g.on.push({ mo: r.mo, n, last: moved.get(`${compKey(r.orderKey, r.component)}\u0000${lc(s.stage)}`) ?? null });
      groups.set(k, g);
    });
  }
  const out: Bottleneck[] = [...groups.entries()].map(([k, g]) => {
    const p = paceAt(paces, rules, g.line, g.component, g.stage, day), any = movedAny.get(k), paperDays = papers.get(k)?.size ?? 0;
    const lasts = g.on.map((o) => o.last);
    const stalled = lasts.some((x) => x === null) ? null : Math.min(...(lasts as number[]));
    return {
      line: g.line, component: g.component, stage: g.stage, from: g.from, step: `${g.from} → ${g.stage === "Delivery" ? "MTR" : g.stage}`, stepOrder: stageRank(g.stage), waiting: g.waiting, mos: g.on.length,
      mosList: g.on.sort((a, b) => b.n - a.n).map((o) => `${o.mo} ${o.n}`).join(", "),
      pace: p ? round1(p.perDay) : null, byTarget: !!p?.byTarget, daysToClear: p && howSure(paperDays) !== "few" ? round1(g.waiting / p.perDay) : null,
      paperDays, ofDays: window.get(g.line)?.size ?? 0,
      lastMoved: any === undefined ? null : isoOf(any), stalledSince: stalled === null ? null : isoOf(stalled), worst: false,
    };
  });
  const worst = new Map<string, Bottleneck>();
  for (const b of out) {
    if (b.daysToClear === null) continue; // a stage with no days is named by its last move, not ranked
    const k = `${b.line}\u0000${lc(b.component)}`, w = worst.get(k);
    if (!w || b.daysToClear > w.daysToClear!) worst.set(k, b);
  }
  for (const b of worst.values()) b.worst = true;
  return out.sort((a, b) => PRODUCT_LINES.indexOf(a.line) - PRODUCT_LINES.indexOf(b.line) || (b.daysToClear ?? Infinity) - (a.daysToClear ?? Infinity) || b.waiting - a.waiting);
}

const round1 = (n: number) => Math.round(n * 10) / 10;

// ---------- the component's finish ----------

/** An open MO's component and the day it finishes at the pace (null: a stage with units left has no pace). */
export interface ComponentFinish {
  line: ProductLine; orderKey: string; mo: string; component: string; planned: number;
  /** Units it still has to finish at its finish step. */
  left: number;
  /** The stage that sets the day (its queue takes longest), the units queued there up to this MO (by plan rank), its
   *  pace and the working days it takes. */
  holdStage: string | null; queue: number; pace: number | null; workdays: number | null;
  finish: number | null;
  /** "pace" (the papers'), "target" (a stage's pace is the target's), or "no pace". */
  basis: "pace" | "target" | "no pace";
}

/** Every open MO's components not finished on `day` and the day each finishes (Beda 16-12): for each stage of its route
 *  with units left, what the MOs up to it on the line's queue (plan rank; the same rank together) still owe that stage,
 *  over the stage's pace, in whole working days; the slowest stage sets the day. */
export function componentFinishesOf(history: readonly FlowFact[], day: number, rules: FlowRules, orderOf: (orderKey: string) => FlowOrder | null, made?: readonly Made[]): ComponentFinish[] {
  const routes = routesOf(history.filter((f) => f.day === day), rules)
    .filter((r) => !r.done && r.status !== "Completed" && r.planned > 0 && (orderOf(r.orderKey)?.open ?? true));
  const paces = pacesOf(history, day, made);
  const rankOf = (k: string) => orderOf(k)?.rank ?? Infinity;
  // each line x component x stage's queue once: what is left at the stage by rank, summed up to each rank
  const queues = new Map<string, { rank: number; upTo: number }[]>();
  for (const r of [...routes].sort((a, b) => rankOf(a.orderKey) - rankOf(b.orderKey))) {
    for (const s of r.stages) {
      if (s.left <= 0) continue;
      const k = paceKey(r.line, r.component, s.stage), q = queues.get(k) ?? [], last = q[q.length - 1], rank = rankOf(r.orderKey);
      if (last && last.rank === rank) last.upTo += s.left; else q.push({ rank, upTo: (last?.upTo ?? 0) + s.left });
      queues.set(k, q);
    }
  }
  const queueTo = (k: string, rank: number) => {
    const q = queues.get(k) ?? [];
    let got = 0;
    for (const x of q) { if (x.rank > rank) break; got = x.upTo; }
    return got;
  };
  return routes.map((r) => {
    const rank = rankOf(r.orderKey), last = r.stages[r.stages.length - 1];
    let hold: { stage: string; queue: number; pace: Pace; days: number } | null = null, blind = false;
    for (const s of r.stages) {
      if (s.left <= 0) continue;
      const p = paceAt(paces, rules, r.line, r.component, s.stage, day);
      if (!p) { blind = true; continue; }
      const queue = queueTo(paceKey(r.line, r.component, s.stage), rank), days = Math.ceil(queue / p.perDay - 1e-9);
      if (!hold || days > hold.days) hold = { stage: s.stage, queue, pace: p, days };
    }
    const target = !blind && r.stages.some((s) => s.left > 0 && paceAt(paces, rules, r.line, r.component, s.stage, day)?.byTarget);
    const base = { line: r.line, orderKey: r.orderKey, mo: r.mo, component: r.component, planned: r.planned, left: last?.left ?? 0 };
    if (blind || !hold) {
      const firstBlind = r.stages.find((s) => s.left > 0 && !paceAt(paces, rules, r.line, r.component, s.stage, day));
      return { ...base, holdStage: firstBlind?.stage ?? null, queue: 0, pace: null, workdays: null, finish: null, basis: "no pace" as const };
    }
    return {
      ...base, holdStage: hold.stage, queue: hold.queue, pace: round1(hold.pace.perDay), workdays: hold.days,
      finish: workdayAfter(day, hold.days, rules.isOff), basis: target ? "target" as const : "pace" as const,
    };
  });
}

/** A component's finish beside its due day, as the report, the tool and the alert show it. Days ISO. */
export interface FinishRow extends Omit<ComponentFinish, "finish" | "orderKey"> {
  finish: string | null; due: string | null;
  /** Working days the finish runs past the due day (negative: before it); null when either is unknown. */
  lateBy: number | null; late: boolean; href: string;
}

/** The finishes with their due days (`dueOf`: the component's, serial, null when none). */
export function finishRowsOf(finishes: readonly ComponentFinish[], dueOf: (orderKey: string, component: string) => number | null, isOff: FlowRules["isOff"]): FinishRow[] {
  return finishes.map(({ orderKey, ...f }) => {
    const due = dueOf(orderKey, f.component);
    const lateBy = f.finish !== null && due !== null ? workdaysBetween(due, f.finish, isOff) : null;
    return { ...f, finish: f.finish === null ? null : isoOf(f.finish), due: due === null ? null : isoOf(due), lateBy, late: (lateBy ?? 0) > 0, href: orderHref({ mo: f.mo, line: f.line }) };
  }).sort((a, b) => PRODUCT_LINES.indexOf(a.line) - PRODUCT_LINES.indexOf(b.line) || Number(b.late) - Number(a.late) || (b.lateBy ?? -Infinity) - (a.lateBy ?? -Infinity) || a.mo.localeCompare(b.mo) || a.component.localeCompare(b.component));
}

/** The components projected after their due day, per line (an MO once a line, its late components joined). */
export interface LateComponents { asOf: string; byLine: ByLine<{ line: ProductLine; mo: string; href: string; components: FinishRow[] }> }
export function lateComponentsOf(rows: readonly FinishRow[], day: number): LateComponents {
  const byLine = emptyByLine<{ line: ProductLine; mo: string; href: string; components: FinishRow[] }>();
  for (const r of rows) {
    if (!r.late) continue;
    const list = byLine[r.line], got = list.find((x) => x.mo === r.mo);
    if (got) got.components.push(r); else list.push({ line: r.line, mo: r.mo, href: r.href, components: [r] });
  }
  return { asOf: isoOf(day), byLine };
}

/** The morning alert's words (Markdown): one table per line. */
export const lateComponentsMarkdown = (l: LateComponents, lines: readonly ProductLine[]): string => lineTables(l.byLine, lines, {
  intro: `At the floor's own pace (the last ${PACE_DAYS} recorded days), these components finish after their due day.`,
  header: ["MO", "Component", "Due", "Finishes", "Held at"],
  row: (o) => [`[${o.mo}](${o.href})`, o.components.map((c) => c.component).join(", "), o.components.map((c) => c.due ?? "").join(", "),
    o.components.map((c) => `${c.finish ?? ""} (+${c.lateBy})`).join(", "), o.components.map((c) => c.holdStage ?? "").join(", ")],
  note: "Finishes = the units still owed at each stage by the MOs up to it in the plan's order, over that stage's pace; the slowest stage sets the day.",
});

// ---------- the forecast's accuracy ----------

/** A component that finished in the period, and a forecast made `horizon` working days before it. */
export interface ForecastCheck {
  line: ProductLine; mo: string; component: string; horizon: number;
  /** The day it really finished (first recorded day done at its finish step), the day the forecast was made and its day. */
  finished: string; madeOn: string | null; forecast: string | null; basis: ComponentFinish["basis"] | null;
  /** Working days it really finished after the forecast (negative: before); null when no forecast was made. */
  deviation: number | null; absDeviation: number | null;
  /** 1 when within ±1 working day, 0 when not, null when no forecast: its mean is the share within ±1 day. */
  within1: number | null;
}

/** The forecasts of the components that finished from `from` to `to` (serials), each as it was made on the recorded
 *  day `horizon` working days before (the latest recorded day on or before it), from the facts of that day. A component
 *  already done on the first day of the facts is not judged (its finish is not seen). */
export function forecastChecksOf(history: readonly FlowFact[], from: number, to: number, rules: FlowRules, orderOf: (orderKey: string) => FlowOrder | null): ForecastCheck[] {
  const facts = new Map<number, FlowFact[]>();
  for (const f of history) (facts.get(f.day) ?? facts.set(f.day, []).get(f.day)!).push(f);
  const days = [...facts.keys()].sort((a, b) => a - b), made = madeOf(history);
  const byDay = new Map(days.map((d) => [d, routesOf(facts.get(d)!, rules)]));
  const firstDone = new Map<string, { day: number; route: ComponentRoute }>(), seenOpen = new Set<string>();
  for (const d of days) for (const r of byDay.get(d)!) {
    const k = compKey(r.orderKey, r.component);
    if (!r.done) { seenOpen.add(k); continue; }
    if (seenOpen.has(k) && !firstDone.has(k)) firstDone.set(k, { day: d, route: r });
  }
  const forecasts = new Map<number, Map<string, ComponentFinish>>();
  // a forecast as made that day: the orders open then (its facts' status), the rank of today's plan
  const madeOn = (d: number) => forecasts.get(d) ?? forecasts.set(d, new Map(componentFinishesOf(facts.get(d)!, d, rules, (k) => {
    const o = orderOf(k);
    return o ? { rank: o.rank, open: true } : null;
  }, made).map((f) => [compKey(f.orderKey, f.component), f]))).get(d)!;
  const out: ForecastCheck[] = [];
  for (const [k, { day: f, route }] of firstDone) {
    if (f < from || f > to) continue;
    for (const h of ACCURACY_HORIZONS) {
      const by = workdayBefore(f, h, rules.isOff);
      const on = [...days].reverse().find((d) => d <= by && d < f);
      const fc = on === undefined ? undefined : madeOn(on).get(k);
      const dev = fc?.finish != null ? workdaysBetween(fc.finish, f, rules.isOff) : null;
      out.push({
        line: route.line, mo: route.mo, component: route.component, horizon: h, finished: isoOf(f), madeOn: on === undefined ? null : isoOf(on),
        forecast: fc?.finish != null ? isoOf(fc.finish) : null, basis: fc?.basis ?? null,
        deviation: dev, absDeviation: dev === null ? null : Math.abs(dev), within1: dev === null ? null : Math.abs(dev) <= 1 ? 1 : 0,
      });
    }
  }
  return out.sort((a, b) => PRODUCT_LINES.indexOf(a.line) - PRODUCT_LINES.indexOf(b.line) || a.finished.localeCompare(b.finished) || a.mo.localeCompare(b.mo) || a.component.localeCompare(b.component) || a.horizon - b.horizon);
}

/** The checks summed per line x component x horizon: how many, the mean deviation (bias: + = finishes later than
 *  forecast), the mean of its size and the share within ±1 working day. */
export interface AccuracySummary { line: ProductLine; component: string; horizon: number; finished: number; judged: number; meanDeviation: number | null; meanAbs: number | null; within1: number | null }
export function accuracySummaryOf(checks: readonly ForecastCheck[]): AccuracySummary[] {
  const g = new Map<string, ForecastCheck[]>();
  for (const c of checks) { const k = `${c.line}\u0000${c.component}\u0000${c.horizon}`; (g.get(k) ?? g.set(k, []).get(k)!).push(c); }
  const mean = (xs: number[]) => (xs.length ? round1(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
  return [...g.values()].map((cs) => {
    const j = cs.filter((c) => c.deviation !== null);
    return {
      line: cs[0].line, component: cs[0].component, horizon: cs[0].horizon, finished: cs.length, judged: j.length,
      meanDeviation: mean(j.map((c) => c.deviation!)), meanAbs: mean(j.map((c) => c.absDeviation!)), within1: j.length ? j.filter((c) => c.within1 === 1).length / j.length : null,
    };
  });
}
