import { screenLineOf, type ProductLine } from "@/lib/domain/lines";
import { missingAt, trackerDeptOf } from "@/lib/domain/trackerFocus";
import { activeBoms, hasMapOf, lineOrders, orderBlocks } from "./bomMap";
import type { OrderPartsStage, OrderParts } from "./engine/types";
import type { ConsistencyCheck, Grid } from "./engine";

type Run = Parameters<typeof lineOrders>[0] & { parts: readonly OrderParts[]; pmap: Grid };
export function stageKits(stage: OrderPartsStage) {
  // The engine has already allocated loose pieces and whole units to this exact order.
  const keys = stage.parts.filter(p => p.key);
  const ready = Math.max(0, Math.floor(Math.min(stage.plan, stage.done,
    ...keys.map(p => p.perUnit > 0 ? p.done / p.perUnit : 0))));
  const shortages = keys.filter(p => p.needed > p.done).map(p => ({
    part: p.no === null ? p.name : "#" + p.no, name: p.name, perUnit: p.perUnit,
    left: p.needed - p.done, next: Math.max(0, (ready + 1) * p.perUnit - p.done)
  }));
  return { ready, waiting: Math.max(0, stage.plan - ready), shortages };
}

export function kitOrders(run: Run, line: ProductLine, delivery: boolean) {
  const pick = orderBlocks(run.parts.filter(b => screenLineOf(b.line) === line));
  const mapped = hasMapOf(run.pmap, line);
  return lineOrders(run, line).filter(o => o.qty > 0).map(o => {
    const blocks = pick(o);
    // a map's gaps (none, or lines its check refuses) are listed on the one Gaps tab, not here (#714)
    const issues = new Set<string>();
    const hasMap = mapped(o.bom);
    if (!blocks.length && o.open) issues.add("No stage detail");
    if (!o.open && o.complete < o.qty) issues.add("Closed below plan");
    if (o.complete > o.qty) issues.add("Above plan");
    const stages = blocks.flatMap(b => b.components.flatMap(c => {
      return c.stages.filter(s => delivery || s.stage !== "Delivery").map(s => {
        // a later stage above an earlier one is the engine's Stage order (ADR 0090), read by Data quality
        if (s.done > s.plan || s.parts.some(p => p.done > p.needed)) issues.add("Above plan");
        return { month:b.month, component:c.component, stage:s.stage || "All stages done", plan:s.plan,
          ...stageKits(s), missing: s.parts.some(p => p.key && p.missing),
          started:s.done > 0 || s.parts.some(p => p.done > 0) };
      });
    }));
    const started = o.complete > 0 || stages.some(s => s.started);
    const missing = stages.some(s => s.missing);
    const missingDepts = new Set(stages.filter(s => s.missing).map(s => trackerDeptOf(line, s.stage)).filter((d): d is string => !!d));
    const filters = [o.status === "Delayed" && "delayed", missing && "missing", ...[...missingDepts].map(missingAt),
      o.complete >= o.qty ? "ready" : started ? "started" : "idle"].filter((f): f is string => !!f);
    return { ...o, hasMap, issues:[...issues], stages, filters };
  });
}
export type KitOrder = ReturnType<typeof kitOrders>[number];

export function trackerFocus(run: Run | null, line: ProductLine, delivery: boolean) {
  return run ? Object.fromEntries(kitOrders(run,line,delivery).filter(o => o.open).map(o => [
    JSON.stringify([o.mo,o.bom,o.months]),o.filters
  ])) : {};
}

/** Compare like scopes: Dashboard includes closed orders. Trace shows active BOMs. */
export function reconciliation(run:Run,line:ProductLine, dashboard:{planned:number;done:number}) {
  const orders=lineOrders(run,line);
  const trace=activeBoms({orders,blocks:run.parts.filter(b=>screenLineOf(b.line)===line),
    hasMap:hasMapOf(run.pmap,line),weekBoms:new Set(),month:""});
  const sum=(rows:readonly {qty:number;complete:number}[])=>rows.reduce((v,r)=>({
    planned:v.planned+r.qty,done:v.done+r.complete
  }),{planned:0,done:0});
  const format=(s:typeof dashboard)=>s.done+" / "+s.planned;
  const compare=(label:string,a:typeof dashboard,b:typeof dashboard):ConsistencyCheck=>
    ({name:line+" "+label,ok:format(a)===format(b),what:"Done / planned "+format(a)+" vs "+format(b)});
  return [compare("Plan Tracker vs Dashboard",sum(orders),dashboard),
    compare("open Plan Tracker vs Trace",sum(orders.filter(o=>o.open && o.qty>0 && o.bom.trim())),sum(trace))];
}
