import { FINISHING_LABEL, SHOT_BLAST } from "@/lib/domain/terms";
import { isPaintExempt, type Item } from "@/lib/domain/constants";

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
  // pcs of a Balance promise the app added itself: earlier weeks dated them, the
  // order has not made them and this week's sheet forgot to carry them (ADR
  // 0049), with the weeks they come from. Absent when none.
  auto?: { qty: number; from: number[] };
  // pcs of `req` the sheet had ALREADY promised earlier this plan — the order
  // does not need them twice. Shown struck through, never counted as work owed.
  over: number;
  cut: number; // every figure below is capped at `req - na`
  weld: number;
  shb: number; // Shot Blast — every component's, the core's last stage — plus outsourced qty
  finish: number; // Painting, or SHOT BLAST for the core — plus outsourced qty
  delivered: number;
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
  { value: "shb", label: SHOT_BLAST, short: "SHB" },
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

/** The Weekly view's unit card (Beda 15-12): the transformers the days in view promise and how many of them the
 *  measured stage has made. An order's promise on a day is as many units as its largest component asks; the units
 *  still short are its largest component shortfall, so a unit counts once every component the day promises it has
 *  reached the stage. A project on several orders counts each order on its own. */
export function weeklyUnitStats(days: readonly WeeklyPlanDay[], metric: WeeklyStage): { need: number; done: number } {
  let need = 0, done = 0;
  for (const d of days) for (const r of d.rows) for (const o of r.orders ?? [r]) {
    let owed = 0, short = 0;
    for (const c of Object.values(o.items) as WeeklyPlanCell[]) {
      const q = Math.max(0, owedOf(c));
      owed = Math.max(owed, q);
      short = Math.max(short, q - Math.min(c[metric], q));
    }
    need += owed;
    done += owed - short;
  }
  return { need, done };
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
