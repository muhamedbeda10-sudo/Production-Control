import { screenLineOf, type ProductLine } from "@/lib/domain/lines";
import { invalidComponents } from "@/lib/domain/rules/mapIntegrity";
import { partNos, paperPieces } from "@/lib/domain/rules/partNumbers";
import { isoOf } from "@/lib/domain/dates";
import { missingAt, trackerDeptOf } from "@/lib/domain/trackerFocus";
import { LOG_COLS as L, partsMapLines } from "./engine/inputs/tables";
import { activeBoms, hasMapOf, lineOrders, orderBlocks } from "./bomMap";
import { lineOfLog } from "./recordingLog";
import { PMAP_LINES, norm } from "./partsMap";
import { cellText } from "./cells";
import type { OrderPartsStage, OrderParts } from "./engine/types";
import type { Grid, LogCheck } from "./engine";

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
  const invalid = invalidComponents(partsMapLines(run.pmap));
  const generic = line === "TR" ? [] : PMAP_LINES[line];
  return lineOrders(run, line).filter(o => o.qty > 0).map(o => {
    const blocks = pick(o);
    const issues = new Set<string>();
    const hasMap = mapped(o.bom);
    if (!hasMap && o.open) issues.add("No parts map");
    if (!blocks.length && o.open) issues.add("No stage detail");
    if (!o.open && o.complete < o.qty) issues.add("Closed below plan");
    if (o.complete > o.qty) issues.add("Above plan");
    const stages = blocks.flatMap(b => b.components.flatMap(c => {
      if ([o.bom, ...generic].some(m => invalid.has(norm(m) + "|" + norm(c.component)))) issues.add("Invalid map");
      return c.stages.filter(s => delivery || s.stage !== "Delivery").map((s,i,route) => {
        const prev = route[i - 1];
        if (s.done > s.plan || s.parts.some(p => p.done > p.needed)) issues.add("Above plan");
        if (prev && s.stage !== "Delivery" && !(line === "TR" && s.stage === "Bending") &&
            s.plan === prev.plan && s.done > prev.done) issues.add("Stage ahead");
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

export function paperReview(log: Grid, checks: readonly LogCheck[], line: ProductLine) {
  const seen = new Map<string,number>();
  const issues: { reason:string; detail:string; day:string; mo:string; bom:string; pieces:number|null }[] = [];
  log.forEach((row,i) => {
    const ck = checks[i], qty = row[L.qty], date = row[L.date];
    if (!ck || typeof qty !== "number" || qty <= 0 || lineOfLog(row,ck.line) !== line) return;
    const numbers = partNos(cellText(row[L.partsNo]));
    const key = JSON.stringify([date,...[L.shift,L.stage,L.machine,L.fg,L.part,L.mo,L.bom].map(k=>norm(row[k])),qty,numbers]);
    const first = seen.get(key);
    const mo = cellText(row[L.mo]), bom = cellText(row[L.bom]);
    const add = (reason:string, why:string) => issues.push({reason,day:typeof date === "number"? isoOf(Math.floor(date)):cellText(date),mo,bom,
      detail:[row[L.stage],row[L.machine],row[L.part],row[L.partsNo] && "#" + row[L.partsNo],why].filter(Boolean).join(" · "),
      pieces:numbers ? paperPieces(qty,numbers):null});
    if (!numbers || !ck.check.startsWith("✓")) add("Paper check",numbers ? ck.check : "Invalid part numbers");
    else if (!ck.placements.length && !ck.placed && !mo && !bom && cellText(row[L.fg])) add("Unassigned","No order allocation");
    if (first !== undefined && numbers) add("Possible duplicate","Same as log row " + (first+2));
    else seen.set(key,i);
  });
  return issues;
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
  const compare=(label:string,a:typeof dashboard,b:typeof dashboard)=>
    format(a)===format(b)?[]:[label+" · "+format(a)+" vs "+format(b)];
  return [...compare("Tracker vs Dashboard",sum(orders),dashboard),
    ...compare("Open tracker vs Trace",sum(orders.filter(o=>o.open && o.qty>0 && o.bom.trim())),sum(trace))];
}
