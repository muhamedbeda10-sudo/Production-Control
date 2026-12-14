// The capacity planner (Planning → Capacity, spec #119): what the plant can
// make a day at each stage, the load of a mix or of open orders against it,
// and the bottleneck. Pure — the screen, the API the assistant calls and the
// tests all read these, so they all say the same thing.
//
// Two kinds of resource carry the load:
//   MACHINE  a work centre's machines a step runs on (all of them, or the few
//            the step names) — hours a day = Σ units × shifts × (shift + OT) ×
//            availability
//   LABOUR   a pool of people (a worker department) — man-hours a day as the
//            planner set them, else measured from the attendance, else head
//            count × the day shift's hours
// A step of an item's route loads one machine group (when it has a centre) and
// one labour pool. Utilisation = load / capacity; the bottleneck is the
// resource with the highest utilisation among those with any capacity. A
// resource with no capacity at all is reported, never silently left out.
// Deterministic: the same model and demand give the same answer.

import { isFridayISO, parseISODate, toISODate } from "./dates";
import { cleanPlanWeek } from "./planWeek";
import type { WorkerDept } from "./workerSections";
import { mbKindOfProduct, type MbKind } from "./meterBox";
import { PRODUCT_LINES, isProductLine, isShopLine } from "./lines";

/** The labour pools: the worker departments the capacity counts (no leak test, no LV welding). */
export const CAP_POOLS = ["Cut", "Welding", "ShotBlast", "Painting", "Punching", "Bending", "PaintingLV"] as const satisfies readonly WorkerDept[];
export type CapPool = (typeof CAP_POOLS)[number];
export const CAP_POOL_LABEL: Record<CapPool, string> = {
  Cut: "Fabrication people (TR)",
  Welding: "Welders (TR)",
  ShotBlast: "Shot blast people (TR)",
  Painting: "Painters (TR)",
  Punching: "Punching & LV laser people",
  Bending: "LV benders",
  PaintingLV: "LV painters",
};
export function isCapPool(x: unknown): x is CapPool {
  return typeof x === "string" && (CAP_POOLS as readonly string[]).includes(x);
}
/** A pool's name as the screens show it. */
export const poolLabel = (pool: string): string => (isCapPool(pool) ? CAP_POOL_LABEL[pool] : pool);

export const CONFIDENCES = ["High", "Medium", "Low"] as const;
export type Confidence = (typeof CONFIDENCES)[number];

/** The kVA a step is costed at when the order gives none — flagged on the result. */
export const DEFAULT_KVA = 500;

export interface CapMachineIn {
  id: number;
  code: string;
  name: string;
  workCenterId: number | null;
  active: boolean;
  units: number;
  shiftsPerDay: number;
  shiftHours: number;
  otHours: number;
  availPct: number;
}

export interface CapCenterIn {
  id: number;
  code: string;
  name: string;
  dept: string;
}

export interface CapStepIn {
  id: number;
  seq: number;
  workCenterId: number | null;
  machineCodes: string;
  labourPool: string;
  kvaFrom: number | null;
  fgCode: string | null;
  setupMin: number;
  loadMin: number | null;
  runMin: number | null;
  finishMin: number | null;
  ratePerDay: number | null;
  operators: number;
  helpers: number;
  manMin: number | null;
  confidence: string;
  source: string;
  note: string | null;
  active: boolean;
}

/** The plan line whose management target a Capacity item takes (#628 phase 2: one line target, Beda 14-12): the
 *  transformers' assemblies = TX (a unit is one of each), USS / PSS = their own, the meter boxes (DMB / SMB) = MB;
 *  anything else (FP) has none. */
export function targetLineOfItem(line: string, code: string): "TX" | "USS" | "PSS" | "MB" | null {
  const c = code.toUpperCase();
  if (line === "TR") return "TX";
  if (c === "USS" || c === "PSS") return c;
  if (c === "DMB" || c === "SMB" || c === "MB") return "MB";
  return null;
}

/** Each item's target a day from the lines' management targets (LineTarget): a transformer assembly = the TX target;
 *  a line with several items (MB: DMB + SMB) shares its target equally among its active ones; none = 0. */
export function itemTargets(items: readonly Pick<CapItemIn, "id" | "line" | "code" | "active">[], lineTargets: Readonly<Record<string, number | null>>): Map<number, number> {
  const shareOf = new Map<string, number>();
  for (const i of items) {
    const l = targetLineOfItem(i.line, i.code);
    if (i.active && l && l !== "TX") shareOf.set(l, (shareOf.get(l) ?? 0) + 1);
  }
  return new Map(items.map((i) => {
    const l = targetLineOfItem(i.line, i.code), t = l ? lineTargets[l] ?? 0 : 0;
    return [i.id, !i.active || !l || !t ? 0 : l === "TX" ? t : Math.round((t / (shareOf.get(l) ?? 1)) * 10) / 10];
  }));
}

export interface CapItemIn {
  id: number;
  line: string;
  code: string;
  name: string;
  active: boolean;
  /** The management target a day, from the line's (itemTargets; ADR 0088): never typed on the item. */
  targetPerDay: number;
  steps: CapStepIn[];
}

export interface CapLabourIn {
  pool: string;
  /** Set by the planner; null = measured. */
  mhPerDay: number | null;
  /** The attendance's average man-hours a day over its last recorded days (the engine's rows), or null. */
  measured: number | null;
  /** The man-hours of one day's attendance, when the capacity is read for that day (#531): they replace every other
   *  figure; none = the pool's usual figure. */
  day?: number | null;
}

/** The fin machine's rate by kVA (the planning library's Fin rates, ADR 0043): complete fin sets a day for
 *  kvaMin <= kVA < kvaMaxExcl (null: no top). */
export interface FinRateIn { kvaMin: number; kvaMaxExcl: number | null; unitsPerDay: number }

export interface CapModel {
  centers: CapCenterIn[];
  machines: CapMachineIn[];
  items: CapItemIn[];
  labour: CapLabourIn[];
  /** The fin rates and the codes of the fin machine (Plant setup's plan code FIN): a step on it is costed at the rate
   *  of the order's kVA, the one figure the planner uses too (ADR 0043 step 5), not at its own band's. */
  fin?: { rates: FinRateIn[]; machines: string[] };  // set only when the library has fin rates; codes as splitCodes gives them
}

/** The fin sets a day at this kVA (the planner's core/capacity.fin_rate), null when no band holds it. */
export function finRateFor(rates: readonly FinRateIn[], kva: number): number | null {
  return rates.find((r) => kva >= r.kvaMin && (r.kvaMaxExcl === null || kva < r.kvaMaxExcl))?.unitsPerDay ?? null;
}

/** A step given as a rate a day on the fin machine only (its codes, else a work centre that holds the fin machine
 *  alone): its rate is the library's by kVA, not its own. */
export function isFinRateStep(finMachines: readonly string[], machines: readonly Pick<CapMachineIn, "code" | "workCenterId">[], step: Pick<CapStepIn, "ratePerDay" | "machineCodes" | "workCenterId">): boolean {
  if (!finMachines.length || step.ratePerDay === null || step.ratePerDay <= 0) return false;
  const codes = splitCodes(step.machineCodes);
  if (codes.length) return codes.every((c) => finMachines.includes(c));
  // a whole-centre step: only a centre that holds the fin machine alone
  const inCenter = splitCodes(machines.filter((m) => m.workCenterId === step.workCenterId).map((m) => m.code).join(","));
  return inCenter.length > 0 && inCenter.every((c) => finMachines.includes(c));
}

/** A routed step on the fin machine at the fin rate of the order's kVA; any other step as it is. */
export function withFinRate(model: CapModel, step: CapStepIn, kva: number): CapStepIn {
  if (!model.fin || !isFinRateStep(model.fin.machines, model.machines, step)) return step;
  const rate = finRateFor(model.fin.rates, kva);
  return rate === null ? step : { ...step, ratePerDay: rate };
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** One physical machine's hours a day (shifts × (shift + OT) × availability). */
export function machineDayHours(m: Pick<CapMachineIn, "shiftsPerDay" | "shiftHours" | "otHours" | "availPct">): number {
  return Math.max(0, m.shiftsPerDay) * Math.max(0, m.shiftHours + m.otHours) * Math.max(0, m.availPct) / 100;
}

/** A machine row's hours a day — all the alike machines it stands for; 0 when stopped. */
export function machineHoursPerDay(m: CapMachineIn): number {
  return m.active ? Math.max(0, m.units) * machineDayHours(m) : 0;
}

export type LabourBasis = "day" | "set" | "measured" | "none";

/** A labour pool's man-hours a day and where the figure comes from (a day's own attendance first, when one is read). */
export function labourHoursPerDay(l: CapLabourIn | undefined): { hours: number; basis: LabourBasis } {
  if (!l) return { hours: 0, basis: "none" };
  if (l.day !== undefined && l.day !== null && l.day >= 0) return { hours: l.day, basis: "day" };
  if (l.mhPerDay !== null && l.mhPerDay >= 0) return { hours: l.mhPerDay, basis: "set" };
  if (l.measured !== null && l.measured > 0) return { hours: l.measured, basis: "measured" };
  return { hours: 0, basis: "none" };
}

/** A kVA out of an order's text ("1000", "1,500 KVA", "630kVA") — null when none. */
export function parseKva(raw: string | number | null | undefined): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) && raw > 0 ? raw : null;
  const m = String(raw ?? "").replace(/,/g, "").match(/\d+(\.\d+)?/);
  const n = m ? Number(m[0]) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

export const splitCodes = (csv: string | null | undefined): string[] =>
  [...new Set((csv ?? "").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean))].sort();

// ---- resources ----

export interface CapResource {
  key: string;
  kind: "machine" | "labour";
  label: string;
  /** Machine codes of a machine group (active or not); empty for a labour pool. */
  machines: string[];
  hoursPerDay: number;
  /** Labour only: where its figure comes from. */
  basis?: LabourBasis;
}

const poolKey = (pool: string) => `L:${pool}`;

function machineGroup(model: CapModel, centerId: number, codes: string[]): CapResource {
  const center = model.centers.find((c) => c.id === centerId);
  const inCenter = model.machines.filter((m) => m.workCenterId === centerId);
  const picked = codes.length ? inCenter.filter((m) => codes.includes(m.code.toUpperCase())) : inCenter;
  const names = picked.map((m) => m.name);
  const label = `${center?.name ?? `Centre ${centerId}`}${codes.length ? ` — ${[...new Set(names)].join(", ") || codes.join(", ")}` : ""}`;
  return {
    key: `M:${centerId}:${codes.join(",") || "*"}`,
    kind: "machine",
    label,
    machines: picked.map((m) => m.code),
    hoursPerDay: r2(picked.reduce((s, m) => s + machineHoursPerDay(m), 0)),
  };
}

function labourPool(model: CapModel, pool: string): CapResource {
  const { hours, basis } = labourHoursPerDay(model.labour.find((l) => l.pool === pool));
  return { key: poolKey(pool), kind: "labour", label: poolLabel(pool), machines: [], hoursPerDay: r2(hours), basis };
}

// ---- a step's cost ----

/** The steps of an item an order goes through: per `seq`, the FG's own, else
 *  the kVA band, else the general one. A seq with none that fits is a gap. */
export function routeFor(item: CapItemIn, kva: number | null, fg: string | null): { steps: CapStepIn[]; missingSeqs: number[]; usedDefaultKva: boolean } {
  const bySeq = new Map<number, CapStepIn[]>();
  for (const s of item.steps) if (s.active) bySeq.set(s.seq, [...(bySeq.get(s.seq) ?? []), s]);
  const steps: CapStepIn[] = [];
  const missingSeqs: number[] = [];
  let usedDefaultKva = false;
  const fgKey = (fg ?? "").trim().toUpperCase();
  for (const seq of [...bySeq.keys()].sort((a, b) => a - b)) {
    const all = (bySeq.get(seq) ?? []).sort((a, b) => a.id - b.id);
    const own = fgKey ? all.find((s) => (s.fgCode ?? "").trim().toUpperCase() === fgKey) : undefined;
    if (own) { steps.push(own); continue; }
    const bands = all.filter((s) => s.kvaFrom !== null && !s.fgCode).sort((a, b) => (a.kvaFrom ?? 0) - (b.kvaFrom ?? 0));
    if (bands.length) {
      const k = kva ?? DEFAULT_KVA;
      if (kva === null) usedDefaultKva = true;
      // the smallest band at or above the order's kVA (spec #119); above every band, the largest
      steps.push(bands.find((s) => (s.kvaFrom ?? 0) >= k) ?? bands[bands.length - 1]);
      continue;
    }
    const general = all.find((s) => s.kvaFrom === null && !s.fgCode);
    if (general) steps.push(general);
    else missingSeqs.push(seq);
  }
  return { steps, missingSeqs, usedDefaultKva };
}

export interface StepCost {
  machineKey: string | null;
  poolKey: string;
  /** Machine minutes of one unit, the setup apart. */
  unitMin: number;
  /** Machine minutes of the setup — once for each order on the step. */
  setupMin: number;
  /** Man-minutes of one unit, setups apart. */
  manUnitMin: number;
  /** Man-minutes of one setup. */
  manSetupMin: number;
  /** Why the step cannot be costed — null when it can. */
  missing: string | null;
}

export function stepCost(model: CapModel, step: CapStepIn, group: CapResource | null): StepCost {
  const crew = Math.max(0, step.operators) + Math.max(0, step.helpers);
  const timed = [step.loadMin, step.runMin, step.finishMin].filter((v): v is number => v !== null);
  let unitMin = timed.reduce((s, v) => s + Math.max(0, v), 0);
  let missing: string | null = null;
  if (step.ratePerDay !== null && step.ratePerDay > 0) {
    const ms = model.machines.filter((m) => group?.machines.includes(m.code) && m.active);
    const units = ms.reduce((s, m) => s + Math.max(0, m.units), 0);
    // one machine's day: the group's hours over its machines
    const dayMin = units > 0 ? (ms.reduce((s, m) => s + machineHoursPerDay(m), 0) / units) * 60 : 0;
    if (dayMin > 0) unitMin = dayMin / step.ratePerDay;
    else missing = "a rate a day, but no running machine to give the day's minutes";
  } else if (timed.length === 0 && step.manMin === null) {
    missing = "no time given";
  }
  const setupMin = Math.max(0, step.setupMin);
  return {
    machineKey: group?.key ?? null,
    poolKey: poolKey(step.labourPool),
    unitMin: group ? unitMin : 0,
    setupMin: group ? setupMin : 0,
    manUnitMin: step.manMin !== null ? Math.max(0, step.manMin) : unitMin * crew,
    manSetupMin: setupMin * crew,
    missing,
  };
}

// ---- demand ----

/** What is asked of one item: an order's item, a what-if, or a daily mix. */
export interface CapDemand {
  /** The order it belongs to (an MO, "what-if 1", "daily mix"). */
  ref: string;
  line: string;
  code: string;
  kva: number | null;
  fg: string | null;
  qty: number;
  /** Units still to make at a labour pool's stage, where it differs from qty. */
  qtyByPool?: Partial<Record<string, number>>;
}

export interface CapGap {
  ref: string;
  item: string;
  why: string;
}

interface Loaded {
  resources: Map<string, CapResource>;
  /** Minutes per resource for each demand, in the demand's order. */
  perDemand: Map<string, number>[];
  warnings: string[];
  gaps: CapGap[];
}

/** The minutes each demand puts on each resource: its units' time, and one
 *  setup on each step's machines (a demand is one order's item — in a daily
 *  mix, one order of the item that day). */
export function loadDemands(model: CapModel, demands: CapDemand[]): Loaded {
  const resources = new Map<string, CapResource>();
  const warnings = new Set<string>();
  const gaps: CapGap[] = [];
  const res = (r: CapResource) => {
    if (!resources.has(r.key)) resources.set(r.key, r);
    return resources.get(r.key)!;
  };
  const perDemand = demands.map((d) => {
    const out = new Map<string, number>();
    const add = (key: string, min: number) => { if (min > 0) out.set(key, (out.get(key) ?? 0) + min); };
    const item = model.items.find((i) => i.active && i.line === d.line && i.code === d.code);
    if (!item) {
      gaps.push({ ref: d.ref, item: `${d.line} ${d.code}`, why: "no such item in the capacity setup" });
      return out;
    }
    const route = routeFor(item, d.kva, d.fg);
    if (route.usedDefaultKva) warnings.add(`${d.ref}: no kVA on the order — costed at ${DEFAULT_KVA} kVA`);
    for (const seq of route.missingSeqs) gaps.push({ ref: d.ref, item: item.code, why: `step ${seq}: no figures for ${d.fg ? `FG ${d.fg}` : "it"} and no general step` });
    if (route.steps.length === 0 && route.missingSeqs.length === 0) gaps.push({ ref: d.ref, item: item.code, why: "the item has no route" });
    for (const routed of route.steps) {
      const step = withFinRate(model, routed, d.kva ?? DEFAULT_KVA);
      const q = Math.max(0, d.qtyByPool?.[step.labourPool] ?? d.qty);
      if (q <= 0) continue;
      const group = step.workCenterId !== null ? res(machineGroup(model, step.workCenterId, splitCodes(step.machineCodes))) : null;
      const pool = res(labourPool(model, step.labourPool));
      const c = stepCost(model, step, group);
      if (c.missing) { gaps.push({ ref: d.ref, item: item.code, why: `step ${step.seq}: ${c.missing}` }); continue; }
      if (group) add(group.key, q * c.unitMin + c.setupMin);
      add(pool.key, q * c.manUnitMin + c.manSetupMin);
    }
    return out;
  });
  return { resources, perDemand, warnings: [...warnings], gaps };
}

export interface ResourceLoad extends CapResource {
  loadHours: number;
  /** load / capacity; null when the resource has no capacity ("No capacity"). */
  util: number | null;
  /** The same in minutes (brief part 14, Resource Load): required run + setup minutes, net available minutes, and the
   *  deficit = max(0, required − available) (600 required on 480 available = 125 %, 120 minutes short). */
  requiredMin: number; availableMin: number; deficitMin: number;
}

function summarise(loaded: Loaded, days = 1): ResourceLoad[] {
  const total = new Map<string, number>();
  for (const d of loaded.perDemand) for (const [k, v] of d) total.set(k, (total.get(k) ?? 0) + v);
  return [...loaded.resources.values()]
    .map((r) => {
      const loadHours = (total.get(r.key) ?? 0) / 60;
      const cap = r.hoursPerDay * days;
      const requiredMin = Math.round(loadHours * 60), availableMin = Math.round(cap * 60);
      return { ...r, loadHours: r2(loadHours), util: cap > 0 ? Math.round((loadHours / cap) * 1000) / 1000 : null, requiredMin, availableMin, deficitMin: Math.max(0, requiredMin - availableMin) };
    })
    .sort((a, b) => (a.kind === b.kind ? a.label.localeCompare(b.label) : a.kind === "machine" ? -1 : 1));
}

/** The resource with the highest utilisation (ties: the first in the list). */
export function bottleneckOf(rows: ResourceLoad[]): ResourceLoad | null {
  let best: ResourceLoad | null = null;
  for (const r of rows) if (r.util !== null && r.loadHours > 0 && (best === null || r.util > (best.util ?? 0))) best = r;
  return best;
}

/** Resources a demand needs that have no capacity at all — the result cannot hold there. */
function noCapacity(rows: ResourceLoad[]): string[] {
  return rows.filter((r) => r.util === null && r.loadHours > 0).map((r) => r.label);
}

// ---- the daily view ----

export interface MixLine {
  line: string;
  code: string;
  qty: number;
  kva?: number | null;
  fg?: string | null;
}

export interface ItemDaily {
  line: string;
  code: string;
  name: string;
  target: number;
  /** What the day's mix lets it make: its target held back by its busiest
   *  resource; null when none of its route is in the setup (not costed). */
  expected: number | null;
  /** The most a day of it alone, and the resource that stops it. */
  maxAlone: number | null;
  limitedBy: string | null;
}

export interface DailyResult {
  resources: ResourceLoad[];
  bottleneck: ResourceLoad | null;
  items: ItemDaily[];
  /** Complete units a day of each line's items together (one of each), and what stops them. */
  complete: { line: string; maxPerDay: number | null; limitedBy: string | null }[];
  noCapacity: string[];
  warnings: string[];
  gaps: CapGap[];
}

function maxOf(model: CapModel, demands: CapDemand[]): { max: number | null; by: string | null } {
  // one setup a day whatever the count: the minutes of 1 and of 2 give each
  // resource's minutes a unit and its setup
  const totals = (qty: number) => {
    const l = loadDemands(model, demands.map((d) => ({ ...d, qty })));
    const t = new Map<string, number>();
    for (const d of l.perDemand) for (const [k, v] of d) t.set(k, (t.get(k) ?? 0) + v);
    return { t, resources: l.resources };
  };
  const one = totals(1);
  const two = totals(2).t;
  let max: number | null = null;
  let by: string | null = null;
  for (const [key, min1] of one.t) {
    const r = one.resources.get(key)!;
    const unit = (two.get(key) ?? min1) - min1;
    const setup = min1 - unit;
    const n = r.hoursPerDay > 0 ? (unit > 0 ? Math.max(0, r.hoursPerDay * 60 - setup) / unit : Infinity) : 0;
    if (max === null || n < max) { max = n; by = r.label; }
  }
  return { max: max === null || !Number.isFinite(max) ? null : Math.floor(max * 10) / 10, by: max !== null && Number.isFinite(max) ? by : null };
}

/** A day of the mix: each resource's load against its day, the bottleneck,
 *  what each item can make, and the most of each alone. */
export function dailyCapacity(model: CapModel, mix: MixLine[]): DailyResult {
  const demands: CapDemand[] = mix.filter((m) => m.qty > 0).map((m) => ({ ref: "daily mix", line: m.line, code: m.code, kva: m.kva ?? null, fg: m.fg ?? null, qty: m.qty }));
  const loaded = loadDemands(model, demands);
  const resources = summarise(loaded);
  const utilOf = new Map(resources.map((r) => [r.key, r.util]));
  const items: ItemDaily[] = model.items.filter((i) => i.active).map((i) => {
    const m = mix.find((x) => x.line === i.line && x.code === i.code);
    // Multiple entries (including a TX plus extra tanks) all load this item's resources.
    let target = 0, expected = 0;
    let costed = true;
    demands.forEach((d, index) => {
      if (d.line !== i.line || d.code !== i.code) return;
      target += d.qty;
      const loads = loaded.perDemand[index];
      if (!loads.size) costed = false;
      let worst = 1;
      for (const key of loads.keys()) worst = Math.max(worst, utilOf.get(key) ?? Infinity);
      expected += d.qty / worst;
    });
    const alone = maxOf(model, [{ ref: "alone", line: i.line, code: i.code, kva: m?.kva ?? null, fg: m?.fg ?? null, qty: 1 }]);
    return { line: i.line, code: i.code, name: i.name, target, expected: costed ? Math.floor(expected * 10 + 1e-9) / 10 : null, maxAlone: alone.max, limitedBy: alone.by };
  });
  // a complete unit is one of each assembly — the transformers' only: an LV
  // order is one item (a USS, a meter box), never a set of them
  const lines = [...new Set(model.items.filter((i) => i.active && SET_LINES.includes(i.line)).map((i) => i.line))];
  const complete = lines.map((line) => {
    const one = model.items.filter((i) => i.active && i.line === line && i.targetPerDay > 0).map((i) => {
      const m = mix.find((x) => x.line === i.line && x.code === i.code);
      return { ref: "set", line, code: i.code, kva: m?.kva ?? null, fg: m?.fg ?? null, qty: 1 } satisfies CapDemand;
    });
    const r = one.length ? maxOf(model, one) : { max: null, by: null };
    return { line, maxPerDay: r.max, limitedBy: r.by };
  });
  return { resources, bottleneck: bottleneckOf(resources), items, complete, noCapacity: noCapacity(resources), warnings: loaded.warnings, gaps: loaded.gaps };
}

// ---- loading orders ----

/** The lines whose items make one complete unit together. */
const SET_LINES: readonly string[] = ["TR"];

/** A finish further out than this many working days (about ten years) is given no date. */
export const MAX_FINISH_DAYS = 3000;

/** The working days from a day on: the plant works every day but Friday. */
export function workDays(startISO: string, count: number): string[] {
  const start = parseISODate(startISO);
  if (!start || count <= 0) return [];
  const out: string[] = [];
  for (let d = new Date(start); out.length < count; d.setUTCDate(d.getUTCDate() + 1)) {
    const iso = toISODate(d);
    if (!isFridayISO(iso)) out.push(iso);
  }
  return out;
}

/** Where a loaded order stands: none of it costed, a stage with no capacity,
 *  done after its promised day, done after the horizon, or on time. */
export type OrderState = "uncosted" | "noCapacity" | "late" | "pastHorizon" | "onTime";

export interface OrderLoad {
  ref: string;
  /** Its items, as the screen lists them. */
  items: string[];
  /** Hours it puts on the bottleneck. */
  bottleneckHours: number;
  /** The working day (1-based) its last stage is reached; null when a stage
   *  has no capacity or nothing of it is costed. */
  finishDay: number | null;
  /** None of its items has a route in the setup: no finish day can be given. */
  uncosted: boolean;
  finishISO: string | null;
  /** Inside the horizon. */
  fits: boolean;
  /** The order's promised day (its first oven day in the weekly plans), or null. */
  dueISO: string | null;
  /** Done after its promised day — or never, with a promised day. */
  late: boolean;
  state: OrderState;
}

export interface SimResult {
  days: string[];
  resources: (ResourceLoad & { daysNeeded: number | null })[];
  bottleneck: ResourceLoad | null;
  orders: OrderLoad[];
  overflow: string[];
  late: string[];
  /** Orders none of whose items the setup can cost — no date can be promised. */
  uncosted: string[];
  noCapacity: string[];
  warnings: string[];
  gaps: CapGap[];
}

/** Load the demands, in their order, on the plant from a day for N working
 *  days: each resource works the orders in that order, an order is done the
 *  day its last resource reaches it, and is late after its promised day. */
export function simulateLoad(model: CapModel, demands: CapDemand[], startISO: string, horizonDays: number, dueByRef: Readonly<Record<string, string>> = {}): SimResult {
  const days = workDays(startISO, horizonDays);
  const loaded = loadDemands(model, demands);
  const rows = summarise(loaded, Math.max(1, days.length));
  const resources = rows.map((r) => ({ ...r, daysNeeded: r.hoursPerDay > 0 ? Math.round((r.loadHours / r.hoursPerDay) * 10) / 10 : r.loadHours > 0 ? null : 0 }));
  const bottleneck = bottleneckOf(rows);
  const cum = new Map<string, number>();
  type Acc = Pick<OrderLoad, "ref" | "items" | "bottleneckHours" | "dueISO" | "uncosted"> & { lastDay: number; blocked: boolean };
  const byRef = new Map<string, Acc>();
  demands.forEach((d, i) => {
    const o: Acc = byRef.get(d.ref) ?? { ref: d.ref, items: [], bottleneckHours: 0, dueISO: dueByRef[d.ref] ?? null, uncosted: true, lastDay: 0, blocked: false };
    if (!o.items.includes(d.code)) o.items.push(d.code);
    if (loaded.perDemand[i].size > 0) o.uncosted = false;
    for (const [k, min] of loaded.perDemand[i]) {
      const r = loaded.resources.get(k)!;
      const c = (cum.get(k) ?? 0) + min;
      cum.set(k, c);
      if (bottleneck && k === bottleneck.key) o.bottleneckHours = r2(o.bottleneckHours + min / 60);
      if (r.hoursPerDay > 0) o.lastDay = Math.max(o.lastDay, Math.ceil(c / 60 / r.hoursPerDay - 1e-9));
      else o.blocked = true;
    }
    byRef.set(d.ref, o);
  });
  const finishes = [...byRef.values()].map((o) => ({ o, finishDay: o.blocked || o.uncosted ? null : Math.max(1, o.lastDay) }));
  // the calendar is walked once, and never past MAX_FINISH_DAYS: a tiny capacity
  // can put a finish millions of days out, which is "no date" all the same
  const calendar = workDays(startISO, Math.min(MAX_FINISH_DAYS, Math.max(days.length, ...finishes.map((f) => f.finishDay ?? 0))));
  const orders: OrderLoad[] = finishes.map(({ o, finishDay }) => {
    const finishISO = finishDay !== null ? (calendar[finishDay - 1] ?? null) : null;
    const fits = finishDay !== null && finishDay <= days.length;
    const late = !o.uncosted && o.dueISO !== null && (finishISO === null || finishISO > o.dueISO);
    const state: OrderState = o.uncosted ? "uncosted" : finishDay === null ? "noCapacity" : late ? "late" : fits ? "onTime" : "pastHorizon";
    return { ref: o.ref, items: o.items, bottleneckHours: o.bottleneckHours, dueISO: o.dueISO, uncosted: o.uncosted, finishDay, finishISO, fits, late, state };
  });
  return {
    days, resources, bottleneck, orders,
    overflow: orders.filter((o) => !o.fits && !o.uncosted).map((o) => o.ref),
    late: orders.filter((o) => o.late).map((o) => o.ref),
    uncosted: orders.filter((o) => o.uncosted).map((o) => o.ref),
    noCapacity: noCapacity(rows), warnings: loaded.warnings, gaps: loaded.gaps,
  };
}

// ---- orders → demand ----

/** A transformer order's item with what the Plan Tracker shows done of it (the tracking engine). */
export interface TrItemDone {
  item: string;
  osp: number;
  cut: number;
  weld: number;
  shp: number;
  paint: number;
  /** The core is never painted. */
  painted: boolean;
}

/** A transformer order as the planner loads it: each assembly's cutting still
 *  to do, and the set's welding, shot blast and painting still to do (the
 *  mean of what its items still need at that stage). */
export function trOrderDemands(o: { mo: string; kva: number | null; planQty: number; items: TrItemDone[] }): CapDemand[] {
  const left = (done: number, osp: number) => Math.max(0, o.planQty - osp - done);
  const out: CapDemand[] = [];
  for (const it of o.items) {
    const q = left(it.cut, it.osp);
    if (q > 0) out.push({ ref: o.mo, line: "TR", code: it.item, kva: o.kva, fg: null, qty: q });
  }
  const mean = (xs: number[]) => (xs.length ? r2(xs.reduce((s, x) => s + x, 0) / xs.length) : 0);
  const weld = mean(o.items.map((i) => left(i.weld, i.osp)));
  const shp = mean(o.items.map((i) => left(i.shp, i.osp)));
  const paint = mean(o.items.filter((i) => i.painted).map((i) => left(i.paint, i.osp)));
  if (weld + shp + paint > 0) out.push({ ref: o.mo, line: "TR", code: "SET", kva: o.kva, fg: null, qty: weld, qtyByPool: { Welding: weld, ShotBlast: shp, Painting: paint } });
  return out;
}

const MB_ITEM: Record<MbKind, string> = { D: "DMB", S: "SMB", U: "USS" };

/** The capacity item an LV order is made as: its meter-box kind (the
 *  order's, else its product's), else its product. */
export function lvItemCode(o: { mbKind: string | null; product: string | null }): string | null {
  const kind = (o.mbKind && o.mbKind in MB_ITEM ? o.mbKind : mbKindOfProduct(o.product)) as MbKind | null;
  if (kind) return MB_ITEM[kind];
  const p = (o.product ?? "").toUpperCase();
  if (/\bFP\b|FEEDER/.test(p)) return "FP";
  if (/USS|LSS|PSS|SUB/.test(p)) return "USS";
  return null;
}

/** An open LV order as the planner loads it: what each stage still has to
 *  do of it (the Plan Tracker's state, the tracking engine's), so a box already
 *  punched loads only bending and painting. Null when it maps to no item. */
export function lvOrderDemand(o: {
  mo: string; mbKind: string | null; product: string | null; fgCode: string | null; remaining: number;
  state: { required: number; punch: number; bend: number; paint: number };
}): CapDemand | null {
  const code = lvItemCode(o);
  if (!code) return null;
  const left = (done: number) => Math.max(0, o.state.required - done);
  return {
    ref: o.mo, line: "LV", code, kva: null, fg: o.fgCode, qty: o.remaining,
    qtyByPool: { Punching: left(o.state.punch), Bending: left(o.state.bend), PaintingLV: left(o.state.paint) },
  };
}

// ---- gaps of the setup ----

export interface SetupGap {
  where: string;
  why: string;
}

/** What the setup misses or only guesses: steps of Low confidence, steps with
 *  no time, machine groups with no running machine, pools with no labour. */
export function setupGaps(model: CapModel): SetupGap[] {
  const out: SetupGap[] = [];
  for (const i of model.items.filter((x) => x.active)) {
    const low = i.steps.filter((s) => s.active && s.confidence === "Low");
    if (low.length) out.push({ where: `${i.line} ${i.code}`, why: `${low.length} step(s) of Low confidence: ${[...new Set(low.map((s) => s.source))].join("; ")}` });
    for (const s of i.steps.filter((x) => x.active)) {
      const group = s.workCenterId !== null ? machineGroup(model, s.workCenterId, splitCodes(s.machineCodes)) : null;
      const c = stepCost(model, s, group);
      if (c.missing) out.push({ where: `${i.line} ${i.code} step ${s.seq}`, why: c.missing });
      if (group && group.hoursPerDay <= 0) out.push({ where: `${i.line} ${i.code} step ${s.seq}`, why: `no running machine in ${group.label}` });
    }
  }
  const pools = new Set(model.items.flatMap((i) => (i.active ? i.steps.filter((s) => s.active).map((s) => s.labourPool) : [])));
  for (const p of pools) {
    const { basis } = labourHoursPerDay(model.labour.find((l) => l.pool === p));
    if (basis === "none") out.push({ where: poolLabel(p), why: "no man-hours: set them, or record its attendance, or list its workers" });
  }
  // one line per place and reason
  const seen = new Set<string>();
  return out.filter((g) => !seen.has(`${g.where}|${g.why}`) && !!seen.add(`${g.where}|${g.why}`));
}

/** From this share of its day a resource reads tight (amber). */
export const LOAD_TIGHT = 0.85;
/** Recorded attendance days a labour pool's measured man-hours average over. */
export const MEASURED_DAYS = 20;

/** How a load reads (Beda 4 Dec 2026): over its capacity red, from LOAD_TIGHT amber, else green. */
export type LoadTone = "over" | "tight" | "ok" | "none";
export function loadTone(util: number | null): LoadTone {
  if (util === null) return "none";
  if (util > 1) return "over";
  return util >= LOAD_TIGHT ? "tight" : "ok";
}

// ---- what a simulation is asked (the screen's form, the API's body) ----

export interface WhatIfOrder {
  line: string;
  code: string;
  qty: number;
  kva: number | null;
  fg: string | null;
}

export interface SimInput {
  lines: string[];
  /** Only orders in the selected weekly delivery plan ("WEEK 49"); null = all. */
  planWeek: string | null;
  urgentOnly: boolean;
  /** Only these MOs; empty = every open order that passes the rest. */
  mos: string[];
  whatIf: WhatIfOrder[];
  /** The what-if orders before the open ones (a rush), else after them. */
  whatIfFirst: boolean;
  startISO: string;
  days: number;
}

export const MAX_SIM_DAYS = 60;

// Form values are quantities. The more permissive parseKva also reads free-text order descriptions.
function inputKva(raw: unknown) {
  const text = String(raw ?? "").trim();
  if (!text) return null;
  const n = readCapNumber(text.replace(/\s*kva$/i, ""), 0, Number.MAX_SAFE_INTEGER);
  return n && n > 0 ? n : NaN;
}

/** The day's mix out of what the screen or a caller sent — quantities as
 *  typed ("2,5", "1,200") or numbers; the transformers at the kVA given
 *  ("630 kVA"), when one is. Null for no mix (the targets); the refusal as a string. */
export function parseMix(raw: unknown, kvaRaw: unknown): { mix: MixLine[] | null; kva: number | null } | string {
  const kva = inputKva(kvaRaw);
  if (Number.isNaN(kva)) return "Enter a positive transformer kVA.";
  if (!Array.isArray(raw) || raw.length === 0) return { mix: null, kva };
  if (raw.length > 100) return "Enter at most 100 mix lines.";
  const mix: MixLine[] = [];
  for (const m of raw as Record<string, unknown>[]) {
    if (!m || typeof m !== "object") return "Invalid mix.";
    const code = String(m.code ?? "").trim().toUpperCase();
    const qty = readCapNumber(String(m.qty ?? ""), 0, 100000) ?? 0;
    if (Number.isNaN(qty)) return `${code} a day: a number from 0 to 100000.`;
    const line = String(m.line ?? "");
    if (!isShopLine(line) || !code) return "A mix row needs a line and an item.";
    const itemKva = line === "TR" && kva !== null ? kva : parseKva(m.kva as string | number | null);
    for (const c of unitSteps(line, code)) mix.push({ line, code: c, qty, kva: itemKva, fg: m.fg ? String(m.fg) : null });
  }
  return { mix, kva };
}


/** A simulation's input out of what a form or a caller sent — the refusal as a string. */
export function parseSimInput(raw: unknown, todayISO: string): SimInput | string {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  // the order lines to load (TR, LV, MB: ADR 0026)
  const lines = Array.isArray(o.lines) ? [...new Set(o.lines.filter(isProductLine))] : [...PRODUCT_LINES];
  if (lines.length === 0 && !(Array.isArray(o.whatIf) && o.whatIf.length)) return "Pick a line, or add a what-if order.";
  const startISO = typeof o.startISO === "string" && o.startISO ? o.startISO : todayISO;
  if (!parseISODate(startISO)) return "The start day is a date (YYYY-MM-DD).";
  const days = o.days === undefined ? 6 : Number(o.days);
  if (!Number.isInteger(days) || days < 1 || days > MAX_SIM_DAYS) return `The horizon is 1 to ${MAX_SIM_DAYS} working days.`;
  const mos = Array.isArray(o.mos) ? [...new Set(o.mos.map((m) => String(m).trim()).filter(Boolean))] : [];
  if (mos.length > 500) return "Select at most 500 manufacturing orders.";
  if (Array.isArray(o.whatIf) && o.whatIf.length > 50) return "Add at most 50 what-if orders.";
  const whatIf: WhatIfOrder[] = [];
  for (const w of Array.isArray(o.whatIf) ? (o.whatIf as Record<string, unknown>[]) : []) {
    const qty = readCapNumber(String(w?.qty ?? ""), 0, 100000) ?? 0;
    const line = String(w?.line ?? "");
    const code = String(w?.code ?? "").trim().toUpperCase();
    if (!isShopLine(line) || !code) return "A what-if order needs its line and item.";
    if (!Number.isFinite(qty) || qty <= 0 || qty > 100000) return `What-if ${code}: the quantity is a number above 0.`;
    const fg = typeof w?.fg === "string" && w.fg.trim() ? w.fg.trim() : null;
    const kva = line === "TR" ? inputKva(w?.kva) : null;
    if (Number.isNaN(kva)) return "Enter a positive transformer kVA.";
    whatIf.push({ line, code, qty, kva, fg: line === "TR" ? null : fg });
  }
  const planWeek = cleanPlanWeek(o.planWeek);
  if (planWeek && !/^WEEK ([1-9]|[1-4][0-9]|5[0-3])$/.test(planWeek)) return "Choose one weekly plan from 1 to 53.";
  return { lines, planWeek, urgentOnly: o.urgentOnly === true, mos, whatIf, whatIfFirst: o.whatIfFirst === true, startISO, days };
}

/** A whole transformer (TX, or TR) is its four assemblies and its set; any other item is itself. */
const TX_STEPS = ["CF", "TC", "TN", "CB", "SET"] as const;
export function unitSteps(line: string, code: string): readonly string[] {
  return line === "TR" && (code === "TX" || code === "TR") ? TX_STEPS : [code];
}

/** The demands of what-if orders: a transformer is its four assemblies and its set. */
export function whatIfDemands(w: WhatIfOrder[]): CapDemand[] {
  return w.flatMap((x, i) => {
    const ref = `What-if ${i + 1}`;
    const whole = unitSteps(x.line, x.code).length > 1;
    return unitSteps(x.line, x.code).map((code) => ({ ref, line: x.line, code, kva: x.kva, fg: whole ? null : x.fg, qty: x.qty }));
  });
}

// ---- the Setup view's checks (the form and its action say the same) ----

/** A number out of a form field: null when blank, NaN when it is not one in
 *  [min, max]. Commas in groups of three are thousands ("1,200" = 1200, as
 *  parseKva reads them); a lone other comma is a decimal point ("2,5" = 2.5). */
export function readCapNumber(raw: string, min: number, max: number): number | null {
  const t = raw.trim();
  const s = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t) ? t.replace(/,/g, "") : t.replace(",", ".");
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n * 1000) / 1000 : NaN;
}

export interface MachineCapFields {
  units: number;
  shiftsPerDay: number;
  shiftHours: number;
  otHours: number;
  availPct: number;
}

export function machineCapRefusal(f: MachineCapFields): string | null {
  if (!Number.isInteger(f.units) || f.units < 0 || f.units > 50) return "Machines on the row: a whole number from 0 to 50.";
  if (!Number.isInteger(f.shiftsPerDay) || f.shiftsPerDay < 0 || f.shiftsPerDay > 3) return "Shifts a day: 0 to 3.";
  if (!(f.shiftHours >= 0 && f.shiftHours <= 12)) return "Hours of a shift: 0 to 12.";
  if (!(f.otHours >= 0 && f.otHours <= 8)) return "Overtime on a shift: 0 to 8 hours.";
  if (f.shiftsPerDay * (f.shiftHours + f.otHours) > 24) return "A machine's day is 24 hours at most (shifts × (hours + overtime)).";
  if (!(f.availPct >= 0 && f.availPct <= 100)) return "Availability: 0 to 100 %.";
  return null;
}

export interface StepFields {
  seq: number;
  workCenterId: number | null;
  machineCodes: string;
  labourPool: string;
  kvaFrom: number | null;
  fgCode: string | null;
  setupMin: number;
  loadMin: number | null;
  runMin: number | null;
  finishMin: number | null;
  ratePerDay: number | null;
  operators: number;
  helpers: number;
  manMin: number | null;
  confidence: string;
  source: string;
}

export function stepRefusal(f: StepFields): string | null {
  if (!Number.isInteger(f.seq) || f.seq < 1 || f.seq > 99) return "Step number: 1 to 99.";
  if (!isCapPool(f.labourPool)) return "Pick whose labour the step takes.";
  const nums = [f.kvaFrom, f.setupMin, f.loadMin, f.runMin, f.finishMin, f.ratePerDay, f.manMin];
  if (nums.some((n) => Number.isNaN(n))) return "Times, rates and kVA are numbers from 0.";
  if (f.kvaFrom !== null && f.fgCode) return "A step is for a kVA band or for an FG, not both.";
  if (!Number.isInteger(f.operators) || !Number.isInteger(f.helpers) || f.operators < 0 || f.helpers < 0 || f.operators + f.helpers > 30) return "Operators and helpers: whole numbers, 30 at most together.";
  if (f.ratePerDay !== null && f.workCenterId === null) return "A rate a day is a machine's: pick the work centre.";
  if (f.ratePerDay === null && f.loadMin === null && f.runMin === null && f.finishMin === null && f.manMin === null) return "Give the step a time (load, run, finish or man-minutes) or a rate a day.";
  if (f.workCenterId === null && f.manMin === null && f.operators + f.helpers === 0) return "Hand work needs its man-minutes, or a crew to count the time on.";
  if (!(CONFIDENCES as readonly string[]).includes(f.confidence)) return "Confidence is High, Medium or Low.";
  if (!f.source.trim()) return "Say where the figure comes from (its source).";
  return null;
}
