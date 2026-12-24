// Assembly readiness (brief phase 3, parts 05 and 09): per open order, the whole kits its components make to date, the
// kits free for transfer, the first step that holds the next kit back, and each component's stage balance (the Batch
// Balance). Read off the engine's orders and its Parts window (`orderPartsOf`), never worked out here: a kit is the
// engine's whole unit, a component's stage figure is the engine's. A component is ready at its finish step (Routing,
// #1109): a stage after it (Delivery, which LV / MB never record; TR's is the MTR, shown as transferred) never holds a kit.
// Pure.
import { isoOf } from "@/lib/domain/dates";
import { orderHref } from "@/lib/domain/links";
import { PRODUCT_LINES, screenLineOf, type ProductLine } from "@/lib/domain/lines";
import { cellText as text } from "./cells";
import { SHOT, type Routing } from "@/lib/domain/rules/routing";
import type { OrderParts, OrderPartsStage, TrackOutput } from "./engine";
import { shotOpen } from "./engine/result";

/** A component's stage balance on one order: whole sets made of the plan, left, and over. */
export interface StageBalance { stage: string; plan: number; done: number; left: number }
/** A component of an order: its stages in route order, the whole sets ready (done at its finish step), whether it holds
 *  the next kit back (ready = the kits made, the order not made in full) and the first stage it waits at. */
export interface ComponentBalance { component: string; ready: number; holds: boolean; waitsAt: string | null; stages: StageBalance[] }

/** The plan stage a component is finished at (Routing's `finishOf`). */
export type FinishOf = (line: string, component: string) => string;

const SHOT_STAGE = SHOT.toLowerCase();

/** The Parts window with the Shot Blasting a transformer unit waits for (ADR 0135) as a stage of its component, after
 *  its finish step: the units left there hold the order like any stage's. The figure is the engine's shot blasting to
 *  date. A component whose route marks no wait on the day is given back as it is. */
export function withShotWait(out: TrackOutput, partsOf: readonly OrderParts[], routing: Pick<Routing, "finishOf" | "waitsForShot">, day: string): readonly OrderParts[] {
  const waits = new Set(partsOf.filter((p) => p.line === "TX").flatMap((p) => p.components.map((c) => c.component)).filter((c) => routing.waitsForShot("TX", c, day)));
  if (!waits.size) return partsOf;
  const lines = new Map(out.result.plans.TX.map((x) => [x.orderKey.toLowerCase(), x]));
  return partsOf.map((p) => {
    const x = p.line === "TX" ? lines.get(p.key.toLowerCase()) : undefined;
    return !x ? p : { ...p, components: p.components.map((c) => {
      const plan = c.stages[0]?.plan ?? 0, done = Math.min(plan, x.shotBlast[c.component] ?? 0);
      const at = c.stages.findIndex((s) => s.stage === routing.finishOf("TX", c.component));
      if (!waits.has(c.component) || at < 0 || !shotOpen(x, c.component)) return c;
      return { ...c, stages: [...c.stages.slice(0, at + 1), { stage: SHOT, plan, done, left: plan - done, nextUnit: null, parts: [], madeDay: 0, madeNight: 0 }, ...c.stages.slice(at + 1)] };
    }) };
  });
}

/** A component's stages up to its finish step, and the shot blasting a unit waits for right after it (`withShotWait`):
 *  a stage after them is not making it. With no finish step known, every stage but Delivery. */
export function stagesToFinish(line: string, c: OrderParts["components"][number], finishOf?: FinishOf): OrderPartsStage[] {
  const finish = finishOf?.(line, c.component).trim().toLowerCase() ?? "";
  const at = finish ? c.stages.findIndex((s) => s.stage.trim().toLowerCase() === finish) : -1;
  const wait = at >= 0 && c.stages[at + 1]?.stage.trim().toLowerCase() === SHOT_STAGE ? 1 : 0;
  return at >= 0 ? c.stages.slice(0, at + 1 + wait) : c.stages.filter((s) => s.stage !== "Delivery");
}
const readyOf = (stages: readonly OrderPartsStage[]) => (stages.length ? Math.min(...stages.map((s) => s.done)) : 0);

/** What holds the next kit back: the component, the earliest stage of its route at the kits made (a later stage not
 *  started is not the cause), the parts short at that stage and the kits that making it would release. */
export interface KitBlocker {
  component: string;
  stage: string;
  /** Pieces short for the next kit at that stage, by part (Parts #); empty when the stage is recorded in whole units. */
  parts: { part: string; nextKit: number; wholeOrder: number }[];
  /** Whole units the stage still owes the order. */
  wholeOrder: number;
  /** Kits the other components already allow beyond the kits made: what making this step releases (0 when another
   *  component holds the same kit). */
  releases: number;
}

export interface OrderReadiness {
  line: ProductLine;
  mo: string;
  bom: string;
  planned: number;
  /** Whole kits made: the engine's complete units. */
  kits: number;
  /** Kits gone on (TR: supplied on the MTR); null when the line records no transfer (LV, MB). */
  transferred: number | null;
  /** Kits free for transfer: made less transferred, each counted once (nothing reserves kits in the app). */
  free: number;
  due: string | null;
  blocker: KitBlocker | null;
  components: ComponentBalance[];
  href: string;
}

export interface AssemblyReadiness {
  /** The day the engine counted to (ISO). */
  asOf: string | null;
  byLine: Record<ProductLine, OrderReadiness[]>;
}

const stageBalance = (s: OrderPartsStage): StageBalance => ({ stage: s.stage || "all stages", plan: s.plan, done: s.done, left: s.left });

/** The first step holding kit `kits + 1` back, over the components of one order (null when every component allows it,
 *  or the order is made in full). */
export function kitBlocker(parts: OrderParts, kits: number, planned: number, finishOf?: FinishOf): KitBlocker | null {
  if (kits >= planned) return null;
  const comps = parts.components.map((c) => ({ c: { ...c, stages: stagesToFinish(parts.line, c, finishOf) } })).filter((x) => x.c.stages.length).map((x) => ({ ...x, ready: readyOf(x.c.stages) }));
  if (!comps.length) return null;
  const low = comps.reduce((m, x) => (x.ready < m.ready ? x : m));
  if (low.ready > kits) return null;
  // the earliest stage of its route at the kits made: a later stage cannot pass it
  const stage = low.c.stages.find((s) => s.done <= kits) ?? low.c.stages[low.c.stages.length - 1];
  const others = comps.filter((x) => x !== low).map((x) => Math.min(x.ready, planned));
  const releases = Math.max((others.length ? Math.min(...others) : planned) - kits, 0);
  return {
    component: low.c.component, stage: stage.stage || "all stages", wholeOrder: stage.left, releases,
    parts: stage.parts.filter((p) => p.key && (p.next ?? 0) > 0).map((p) => ({ part: p.no !== null ? `#${p.no}${p.name ? ` ${p.name}` : ""}` : p.name, nextKit: p.next ?? 0, wholeOrder: p.left })),
  };
}

/** Every open order's readiness, per line, earliest due first. */
export function assemblyReadinessOf(out: TrackOutput, partsOf: readonly OrderParts[], rd: number | null, finishOf?: FinishOf): AssemblyReadiness {
  const byKey = new Map(partsOf.map((p) => [p.key, p]));
  const byLine = Object.fromEntries(PRODUCT_LINES.map((l) => [l, [] as OrderReadiness[]])) as Record<ProductLine, OrderReadiness[]>;
  for (const o of out.result.orders) {
    const line = screenLineOf(o.tab), planned = Number(o.plannedQty) || 0, kits = Number(o.done) || 0;
    if (!line || planned <= 0 || kits >= planned) continue;
    const parts = byKey.get(String(o.key)), mo = text(o.mo) || text(o.key);
    const transferred = line === "TR" ? Number(o.deliveredToDate) || 0 : null;
    byLine[line].push({
      line, mo, bom: parts?.bom || text(o.fgCode), planned, kits, transferred,
      free: Math.max(kits - (transferred ?? 0), 0),
      due: typeof o.dueDay === "number" ? isoOf(o.dueDay) : null,
      blocker: parts ? kitBlocker(parts, kits, planned, finishOf) : null,
      components: (parts?.components ?? []).map((c) => {
        const own = stagesToFinish(parts!.line, c, finishOf), ready = readyOf(own);
        return { component: c.component, ready, holds: ready <= kits && kits < planned, waitsAt: own.find((s) => s.stage && s.done <= kits && s.left > 0)?.stage ?? null, stages: c.stages.map(stageBalance) };
      }),
      href: orderHref({ mo, line }),
    });
  }
  for (const l of PRODUCT_LINES) byLine[l].sort((a, b) => (a.due ?? "9").localeCompare(b.due ?? "9") || a.mo.localeCompare(b.mo));
  return { asOf: rd === null ? null : isoOf(rd), byLine };
}
