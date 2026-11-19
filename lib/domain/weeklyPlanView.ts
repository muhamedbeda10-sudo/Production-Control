import { FINISHING_LABEL, isPaintExempt, type Item } from "@/lib/domain/constants";
import { monthsOf } from "@/lib/domain/sheetOrder";

// How the weekly plan's screen reads a plan — the stages it can show, the
// stage a day's achievement is measured at, and the filters — shared with
// the assistant's sheet of the same plan, so the two never disagree. The
// plan's shapes are here too; lib/server/weeklyPlanTracker.ts fills them.

export interface WeeklyPlanCell {
  req: number; // pcs this delivery day asks for (as scheduled — N/A pcs included)
  // pcs of `req` marked N/A on the order (excludedItems) — the plan asked for
  // them but they will NOT be manufactured. Shown, never counted as work owed.
  na: number;
  osp: number; // pcs of this day's promise covered by outsourcing (made outside)
  // pcs of `req` the sheet had ALREADY promised earlier this plan — the order
  // does not need them twice. Shown struck through, never counted as work owed.
  over: number;
  cut: number; // every figure below is capped at `req - na`
  weld: number;
  shb: number; // Shot Blast — every component's, the core's last stage — plus outsourced qty
  finish: number; // Painting, or SHOT BLAST for the core — plus outsourced qty
  delivered: number;
  // closed in the ERP: the day's orders' Done rows of the Close-out log born from their
  // own closings, waterfalled and capped like the stages — null when none of
  // them is planned from CLOSEOUT_EXACT_FROM on (not counted), undefined when the
  // view did not read the ERP (the Cut worklist's, the KPIs')
  closeout?: number | null;
  // what `closeout` is measured against: the promise of the counted orders alone
  // (less than the cell's when it also owes for orders planned before then)
  closeoutOf?: number;
  // made PAST everything this plan asks of the day's orders, per stage —
  // shown beside the order's last promise of the plan; it fills the order's
  // next weekly plan. Absent when nothing was made ahead.
  ahead?: WeeklyAhead;
  // the orders that owe this component TODAY and can actually receive output
  // (N/A ones left out) — the cell records on its one order; a project on
  // several records on its orders' own rows (WeeklyPlanRow.orders)
  mos: string[];
}
/** One component of an order (or of a project's orders) on the MONTHLY plan:
 *  the pieces the orders are for, and what is still left of them at each
 *  stage — over the whole order, whatever week it was done in. */
export interface WeeklyMonth { req: number; left: Record<WeeklyStage, number> }

/** Pieces made ahead of a plan, at each production stage. */
export interface WeeklyAhead { cut: number; weld: number; shb: number; finish: number }

export interface WeeklyPlanRow {
  bom: string;
  soi: string | null;
  description: string | null;
  urgent: boolean; // any of the day's orders for this project is flagged urgent
  // every order (MO) the day's promise for this project is scheduled against,
  // sorted — the MO column; a cell's own `mos` are the ones it records on
  mos: string[];
  req: number; // the day's promise to MANUFACTURE across every component (N/A excluded)
  items: Partial<Record<Item, WeeklyPlanCell>>; // ONLY what the day asks for
  // a project promised on SEVERAL orders today: each order on its own row,
  // under the project's — where the floor records, so every piece sits on the
  // MO the ERP closes it against. Absent for a project on one order.
  orders?: WeeklyPlanMoRow[];
  // the monthly plan of the day's components: the orders' total and what is
  // left of it, summed over every order of the project the delivery day's
  // monthly plan lists (and the ones due today)
  month?: Partial<Record<Item, WeeklyMonth>>;
  // the components Hide finished left out of `items` (and `month`): the
  // measured stage has made all they owe (filterWeeklyDays) — never set by
  // the server
  finished?: Item[];
}
/** One order of a project's day: its own share of the promise and progress.
 *  Pieces logged against the project with no MO fill the project's row only. */
export interface WeeklyPlanMoRow {
  mo: string;
  urgent: boolean;
  req: number; // what this order owes today across its components (N/A excluded)
  items: Partial<Record<Item, WeeklyPlanCell>>; // each cell's `mos` is [mo], or [] when N/A
  month?: Partial<Record<Item, WeeklyMonth>>;
  finished?: Item[]; // as the project row's — its own, and the ones its project finished
}
export interface WeeklyPlanDay {
  iso: string;
  label: string; // "Sat 11/07"
  isToday: boolean;
  isPast: boolean; // the delivery date has passed — it should be finished
  req: number;
  covered: number; // pcs of `req` whose final stage is done
  items: Item[]; // the components THIS day asks for, in pipeline order
  rows: WeeklyPlanRow[];
}
export interface WeeklyPlanTracker {
  planNo: number | null; // null = there are no weekly plans yet
  planNos: number[]; // newest first — what the picker offers
  // the plan of the week today falls in (lib/domain/findPlan.ts currentPlanNo)
  // — what opens when none is picked
  currentPlanNo: number | null;
  days: WeeklyPlanDay[];
  req: number;
  covered: number;
}

export const WEEKLY_STAGES = [
  { value: "cut", label: "Fabrication", short: "Fab" },
  { value: "weld", label: "Welding", short: "Weld" },
  { value: "shb", label: "Shot Blast", short: "SHB" },
  { value: "finish", label: FINISHING_LABEL, short: "Paint" },
  { value: "delivered", label: "Delivered", short: "Dlvd" },
] as const;
export type WeeklyStage = (typeof WEEKLY_STAGES)[number]["value"];

/** The stages picked in the filter ("cut,weld"), in pipeline order — all of
 *  them when none is picked. */
export function weeklyStagesOf(stage: string): WeeklyStage[] {
  const sel = new Set(stage.split(",").filter(Boolean));
  const picked = WEEKLY_STAGES.filter((o) => sel.has(o.value));
  return (picked.length > 0 ? picked : [...WEEKLY_STAGES]).map((o) => o.value);
}

/** The stage columns one component shows, in pipeline order: the picked ones
 *  — but the core frame is never painted, its shot blast IS its finishing
 *  (`finish` reads the same figure), so it has no finishing column, and with
 *  finishing in view and shot blast not, its shot blast column stands in. */
export function weeklyStagesFor(it: Item, stages: readonly WeeklyStage[]): WeeklyStage[] {
  if (!isPaintExempt(it)) return [...stages];
  const finishing = stages.includes("finish");
  return WEEKLY_STAGES.map((o) => o.value).filter((s) => s !== "finish" && (stages.includes(s) || (s === "shb" && finishing)));
}

/** Achievement is measured at ONE stage — the last one still in view. Filter to
 *  Fabrication and the percentage becomes "how much of this day is fabricated";
 *  pick several and the LAST in pipeline order wins, since a later stage can't
 *  run ahead of an earlier one. Unfiltered it stays at finishing, the final
 *  production stage — delivery lags production and would read as a false zero. */
export const weeklyMetricOf = (stages: readonly WeeklyStage[], filtered: boolean): WeeklyStage =>
  filtered ? stages[stages.length - 1] : "finish";

/** The orders each monthly plan lists for each of the projects, keyed
 *  "<month label>|<bom>" — what a project's row reads its month from. */
export function projectMonthMos(
  orders: readonly { mo: string; bom: string; months?: string; source?: string | null }[],
  boms: ReadonlySet<string>,
  months: ReadonlySet<string>,
): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const o of orders) {
    if (!boms.has(o.bom)) continue;
    for (const m of monthsOf({ months: o.months, source: o.source ?? null })) {
      if (!months.has(m)) continue;
      const k = `${m}|${o.bom}`;
      if (!out.has(k)) out.set(k, []);
      out.get(k)!.push(o.mo);
    }
  }
  return out;
}

/** What the weekly plan still asks of each order for one component at one
 *  stage — its promises over every day of the plan less what fills them —
 *  MO → pieces. A total typed on a project's merged row fills these first. */
export function weeklyNeedByMo(days: readonly WeeklyPlanDay[], item: Item, stage: WeeklyStage): Map<string, number> {
  const need = new Map<string, number>();
  const add = (c: WeeklyPlanCell | undefined) => {
    if (!c || c.mos.length !== 1) return;
    const n = Math.max(0, owedOf(c) - c[stage]);
    need.set(c.mos[0], (need.get(c.mos[0]) ?? 0) + n);
  };
  for (const d of days) {
    for (const r of d.rows) {
      if (r.orders) for (const o of r.orders) add(o.items[item]);
      else add(r.items[item]);
    }
  }
  return need;
}

/** The weekly stage a tracker column (a ledger department) is measured at
 *  for one component — null for one the week has no column for. The core's
 *  shot blast IS its finishing. */
export function weeklyStageOfDept(dept: string, it: Item): WeeklyStage | null {
  if (dept === "Cut") return "cut";
  if (dept === "Welding") return "weld";
  if (dept === "Painting") return "finish";
  if (dept === "ShotBlast") return isPaintExempt(it) ? "finish" : "shb";
  if (dept === "Delivered") return "delivered";
  return null;
}

/** What the week still asks of every order, per component and stage,
 *  "mo|item|stage" → pieces — the monthly Plan Tracker's merged BOM rows fill
 *  these first, one plan after another, the oldest first (spreadWeeksFirst).
 *  Only the orders that still owe something. */
export function trackerWeekNeed(days: readonly WeeklyPlanDay[]): Record<string, number> {
  const out: Record<string, number> = {};
  const items = new Set(days.flatMap((d) => d.items));
  for (const it of items) {
    for (const { value: st } of WEEKLY_STAGES) {
      for (const [mo, n] of weeklyNeedByMo(days, it, st)) if (n > 0) out[`${mo}|${it}|${st}`] = n;
    }
  }
  return out;
}

/** Work a cell actually OWES: the scheduled qty minus what the order marked
 *  N/A, minus what the sheet had already promised earlier this week. Every
 *  percentage and total reads against this — a promise we will not manufacture,
 *  and a promise asked for twice, can neither hurt nor help a day's score. */
export const owedOf = (c: WeeklyPlanCell): number => c.req - c.na - c.over;

/** How much of a row's owed work the stage covers — null when it owes none. */
export function weeklyCoverage(r: Pick<WeeklyPlanRow, "items">, metric: WeeklyStage): number | null {
  const cells = Object.values(r.items) as WeeklyPlanCell[];
  const owed = cells.reduce((s, c) => s + owedOf(c), 0);
  return owed > 0 ? cells.reduce((s, c) => s + c[metric], 0) / owed : null;
}

/** The stage has made every piece this cell owes — one that owes none (N/A,
 *  or promised earlier) is not work, so it is never "finished". */
export const weeklyCellDone = (c: WeeklyPlanCell, metric: WeeklyStage): boolean => owedOf(c) > 0 && c[metric] >= owedOf(c);

/** A row (a project's, or one of its orders') without the components the
 *  stage finished — its own and the ones in `also`: their cells and their
 *  monthly plan go, its promise is what the rest owes, and `finished` names
 *  what went. The row itself when nothing goes. */
function withoutFinished<R extends Pick<WeeklyPlanMoRow, "req" | "items" | "month" | "finished">>(r: R, metric: WeeklyStage, also?: ReadonlySet<Item>): R {
  const all = Object.keys(r.items) as Item[];
  const finished = all.filter((it) => also?.has(it) || weeklyCellDone(r.items[it]!, metric));
  if (finished.length === 0) return r;
  const keep = <V,>(o: Partial<Record<Item, V>>): Partial<Record<Item, V>> =>
    Object.fromEntries((Object.keys(o) as Item[]).filter((it) => !finished.includes(it)).map((it) => [it, o[it]]));
  const items = keep(r.items);
  return {
    ...r,
    items,
    req: (Object.values(items) as WeeklyPlanCell[]).reduce((n, c) => n + owedOf(c), 0),
    ...(r.month ? { month: keep(r.month) } : {}),
    finished,
  };
}

/** A project's row as Hide finished shows it: the components the stage
 *  finished left out, on its own row and on its orders' (an order's own
 *  finished ones too), and the orders with nothing left to make dropped. */
function hideFinished(r: WeeklyPlanRow, metric: WeeklyStage): WeeklyPlanRow {
  const row = withoutFinished(r, metric);
  if (!r.orders) return row;
  const also = new Set(row.finished);
  const orders = r.orders
    .filter((o) => (weeklyCoverage(o, metric) ?? 0) < 1)
    .map((o) => withoutFinished(o, metric, also))
    .filter((o) => Object.keys(o.items).length > 0);
  // nothing hidden on it or on its orders: the plan's own row
  if (row === r && orders.length === r.orders.length && orders.every((o, i) => o === r.orders![i])) return r;
  // a project left with no order to show reads as a plain row
  return { ...row, orders: orders.length > 0 ? orders : undefined };
}

export interface WeeklyFilters {
  /** Matched against the project, its MOs, the SOI and the description. */
  q?: string;
  /** Leave out what the measured stage has finished: the rows it finished,
   *  and in the rows left the components (and the orders) it finished. */
  hideDone?: boolean;
}

/** The days the screen shows under these filters: each day's rows, its
 *  totals over the SAME rows and stage, and its columns — only the components
 *  those rows ask for (with Hide finished, still owe). A day left with no row
 *  drops out. */
export function filterWeeklyDays(days: readonly WeeklyPlanDay[], f: WeeklyFilters, metric: WeeklyStage): WeeklyPlanDay[] {
  const needle = (f.q ?? "").trim().toLowerCase();
  return days
    .map((d) => {
      const kept = d.rows.filter((r) => {
        if (f.hideDone && (weeklyCoverage(r, metric) ?? 0) >= 1) return false;
        if (!needle) return true;
        return [r.bom, r.soi, r.description, ...r.mos].some((v) => v?.toLowerCase().includes(needle));
      });
      const rows = f.hideDone ? kept.map((r) => hideFinished(r, metric)) : kept;
      let req = 0;
      let covered = 0;
      for (const r of rows) {
        for (const c of Object.values(r.items) as WeeklyPlanCell[]) {
          req += owedOf(c);
          covered += c[metric];
        }
      }
      return { ...d, rows, req, covered, items: d.items.filter((it) => rows.some((r) => r.items[it])) };
    })
    .filter((d) => d.rows.length > 0);
}

const STAGE_SHORT = Object.fromEntries(WEEKLY_STAGES.map((o) => [o.value, o.short])) as Record<WeeklyStage, string>;

/** A weekly plan as a sheet, as the screen lists it: a row per delivery day,
 *  project and component, with a column per stage in view — a stage a
 *  component is not made through (the core frame's painting) reads blank. */
export function weeklyPlanRows(days: readonly WeeklyPlanDay[], stages: readonly WeeklyStage[], metric: WeeklyStage = stages[stages.length - 1]): Record<string, string | number>[] {
  // the columns every row carries: the stages in view, and the shot blast
  // that stands in for the core frame's finishing when only finishing is
  const items = new Set(days.flatMap((d) => d.rows.flatMap((r) => Object.keys(r.items) as Item[])));
  const shown = new Set<WeeklyStage>([...stages, ...[...items].flatMap((it) => weeklyStagesFor(it, stages))]);
  const made = WEEKLY_STAGES.map((o) => o.value).filter((s) => s !== "delivered" && shown.has(s));
  return days.flatMap((d) =>
    d.rows.flatMap((r) =>
      (Object.keys(r.items) as Item[]).map((it) => {
        const c = r.items[it]!;
        // the one stage a component is not made through: the core frame's painting
        const through = (s: WeeklyStage) => !(s === "finish" && isPaintExempt(it));
        return {
          "Delivery date": d.iso, Project: r.bom, MO: r.mos.join(", "), SOI: r.soi ?? "", Component: it,
          Required: c.req,
          // the monthly plan of the day's orders — their total, and what is left at the stage measured
          "Month required": r.month?.[it]?.req ?? "",
          "Month left": r.month?.[it] ? r.month[it]!.left[metric] : "",
          // pcs scheduled but NOT to be manufactured (order marked N/A) and
          // pcs covered by outsourcing — the sheet must read like the screen
          "N/A (not manufactured)": c.na,
          "Already promised earlier": c.over,
          OSP: c.osp,
          // as the screen lists them: the stages it is made through, Close-out, then Delivered
          ...Object.fromEntries(made.map((s) => [STAGE_SHORT[s], through(s) ? c[s] : ""])),
          // made past the plan's promise for the order — it fills its next plan
          ...Object.fromEntries(made.map((s) => [`${STAGE_SHORT[s]} ahead`, through(s) ? c.ahead?.[s as keyof WeeklyAhead] ?? 0 : ""])),
          // closed in the ERP, as the screen's Close-out column — when the plan was read with it
          ...(c.closeout !== undefined ? { "the ERP closed": c.closeout ?? "Not tracked" } : {}),
          ...(stages.includes("delivered") ? { [STAGE_SHORT.delivered]: c.delivered } : {}),
        };
      }),
    ),
  );
}
