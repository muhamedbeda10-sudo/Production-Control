import "server-only";
import { engineTraceLines, engineTracker, engineWeekly } from "./tracking";
import { mapLinesOfBom } from "./partsMap";
import { activeBoms, bomMapOf, hasMapOf, lineOrders, mapPaperOf, type ActiveBom, type BomMap, type MapMo } from "@/lib/tracking/bomMap";
import { componentOfAssembly } from "@/lib/tracking/partsMap";
import { cellKey } from "@/lib/tracking/cells";
import { factoryDayISO, isoOf, MONTH_NAMES } from "@/lib/domain/dates";
import { normMo } from "@/lib/domain/mo";
import { screenLineOf, type ProductLine } from "@/lib/domain/lines";
import type { WeeklyPlanTracker } from "@/lib/domain/weeklyPlanView";

// The BoM map's server side (#536, ADR 0063): the Plan Tracker's own run (engineTracker) read for one line, the weekly
// sheet in force (TR), the parts maps' live lines and Trace's lines, handed to the feed (lib/tracking/bomMap.ts). The
// screen (Trace) and the assistant's `get_bom_map` read these two and nothing else.

/** The plan month in force, as the plans name a month ("December 2026"). */
function monthInForce(): string {
  const [y, m] = factoryDayISO(new Date()).split("-").map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

/** The days of the weekly sheet in force that ask for each MO (TR), by MO. */
function weekDaysOf(w: WeeklyPlanTracker | null): Map<string, MapMo["week"]> {
  const out = new Map<string, MapMo["week"]>();
  for (const d of w?.days ?? []) for (const r of d.rows) {
    const per = r.orders?.length ? r.orders.map((o) => ({ mo: o.mo, items: o.items, req: o.req })) : r.mos.map((mo) => ({ mo, items: r.items, req: r.req }));
    for (const o of per) {
      const k = normMo(o.mo);
      out.set(k, [...(out.get(k) ?? []), { iso: d.iso, label: d.label, items: Object.keys(o.items), req: o.req }]);
    }
  }
  return out;
}

/** Every BoM active on a line now (an open MO on its plans, or on the weekly sheet in force), with the month in force and
 *  the day the papers are counted to. Null while the inputs are not loaded. */
export async function engineActiveBoms(line: ProductLine): Promise<{ boms: ActiveBom[]; month: string; countedTo: string | null } | null> {
  const t = await engineTracker();
  if (!t) return null;
  const week = line === "TR" ? await engineWeekly(null).catch(() => null) : null;
  const weekBoms = new Set((week?.days ?? []).flatMap((d) => d.rows.map((r) => cellKey(r.bom))).filter(Boolean));
  const month = monthInForce();
  return { boms: activeBoms({ orders: lineOrders(t, line), blocks: t.parts.filter((p) => screenLineOf(p.line) === line), month, weekBoms, hasMap: hasMapOf(t.pmap, line) }), month, countedTo: t.countedTo };
}

/** One BoM's map on a line (or one of its MOs, `mo`): null while the inputs are not loaded, or when no order of the
 *  line's plans carries the BoM (nor the MO). */
export async function engineBomMap(line: ProductLine, bomIn: string, moIn?: string | null): Promise<BomMap | null> {
  const t = await engineTracker();
  if (!t) return null;
  const all = lineOrders(t, line);
  const mo = moIn?.trim() ? normMo(moIn) : null;
  const bom = (bomIn.trim() || (mo && all.find((o) => normMo(o.mo) === mo)?.bom) || "").trim();
  const mine = all.filter((o) => cellKey(o.bom) === cellKey(bom) && bom);
  if (!mine.length || (mo && !mine.some((o) => normMo(o.mo) === mo))) return null;
  const week = line === "TR" ? weekDaysOf(await engineWeekly(null).catch(() => null)) : new Map<string, MapMo["week"]>();
  const mos = new Set(mine.map((o) => normMo(o.mo)));
  const [map, lines] = await Promise.all([mapLinesOfBom(line, bom), engineTraceLines(mos, line === "TR" ? "TX" : "LV").catch(() => [])]);
  return bomMapOf({
    line, bom: mine[0].bom.trim(), mo,
    mos: mine.map((o) => ({ mo: o.mo, soi: o.soi, qty: o.qty, complete: o.complete, open: o.open, urgent: o.urgent, months: o.months, status: o.status, due: o.due, delayReason: o.delayReason, week: week.get(normMo(o.mo)) ?? [] })),
    blocks: t.parts.filter((p) => screenLineOf(p.line) === line && mos.has(normMo(p.mo))),
    lines: map?.lines ?? [], untaken: map?.untaken ?? [], model: map?.model ?? null,
    papers: lines.map((e) => mapPaperOf({ ...e, day: e.day === null ? null : isoOf(e.day) })),
    countedTo: t.countedTo, componentOf: componentOfAssembly,
  });
}
