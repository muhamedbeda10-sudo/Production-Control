import "server-only";
import type { ProductLine } from "@/lib/domain/lines";
import { dayKey, dayTreeOf, type DayTree } from "@/lib/tracking/dayTree";
import { factMadeOn } from "./facts";
import { oneOrder } from "./oneOrder";
import { planBomOf } from "./planBoms";
import { engineTracker, logRowsOf } from "./tracking";

// A day's production as a tree (#1398): the day's rows with where their pieces went, the whole units the day's facts
// took through each stage, and what each BoM's next unit waits for off its own page's read, put together by
// lib/tracking/dayTree.ts. Read by Records' "By BoM" and by the assistant.

export async function dayTree(day: string, of: { line?: ProductLine; shift?: "day" | "night" } = {}): Promise<DayTree | null> {
  const run = await engineTracker(day);
  if (!run) return null;
  const [rows, made] = await Promise.all([logRowsOf(day, (e) => (!of.line || e.line === of.line) && (!of.shift || e.shift.toLowerCase() === of.shift), day), factMadeOn(day)]);
  const bomOf = planBomOf(run, day), byMo = (mo: string, line: string | null, fg: string) => bomOf({ line: line as ProductLine, bom: "", fg, mo, placedMo: mo });
  const units = made.map((m) => ({ line: m.line ?? "", bom: m.bom || byMo(m.mo.split(/\s*\+\s*/)[0], m.line, m.fg), component: m.component, stage: m.stage, units: of.shift === "day" ? m.madeDay : of.shift === "night" ? m.madeNight : m.madeDay + m.madeNight }));
  const boms = new Map(rows.flatMap((e) => { const bom = bomOf(e); return bom ? [[dayKey(e.line, bom), { line: e.line, bom }] as const] : []; }));
  const needs = new Map((await Promise.all([...boms].map(async ([key, b]) => { const one = await oneOrder(b.line, { bom: b.bom }, day); return one ? [[key, { ordered: one.rows.reduce((n, r) => n + r.required, 0), finished: one.rows.reduce((n, r) => n + r.made, 0), needs: one.needs }] as const] : []; }))).flat());
  return dayTreeOf({ day, rows, made: units, needs, bomOf });
}
