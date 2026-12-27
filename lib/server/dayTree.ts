import "server-only";
import type { ProductLine } from "@/lib/domain/lines";
import { dayKey, dayTreeOf, type DayTree } from "@/lib/tracking/dayTree";
import { recordedPieces } from "@/lib/domain/rules/partNumbers";
import type { LogEntry } from "@/lib/tracking/recordingLog";
import { wentOf } from "@/lib/tracking/rowPlaces";
import { factMadeOn, factVerdictsOn } from "./facts";
import { oneOrder } from "./oneOrder";
import { planBomOf } from "./planBoms";
import { engineTracker, logRowsOf } from "./tracking";

// A day's production as a tree (#1398): the day's rows with where their pieces went, the whole units the day's facts
// took through each stage, and what each BoM's next unit waits for off its own page's read, put together by
// lib/tracking/dayTree.ts. Read by Records' "By BoM" and by the assistant.

export async function dayTree(day: string, of: { line?: ProductLine; shift?: "day" | "night" } = {}): Promise<DayTree | null> {
  const run = await engineTracker(day);
  if (!run) return null;
  const [read, made, verdicts] = await Promise.all([logRowsOf(day, (e) => !of.shift || e.shift.toLowerCase() === of.shift, day), factMadeOn(day), factVerdictsOn(day)]);
  // where the pieces went is the day's own verdict, as its units are; the newest run may have moved them since
  const rows = read.map((e): LogEntry => { const v = verdicts.get(e.id); return v ? { ...e, placedMo: v.placements[0]?.mo ?? e.mo, placedOn: v.placements.map(({ mo, units }) => ({ mo, units })), went: wentOf(v, recordedPieces(e) ?? e.qty ?? 0) } : e; });
  const bomOf = planBomOf(run, day), mine = rows.filter((e) => !of.line || bomOf(e).line === of.line);
  const units = made.map((m) => ({ ...(m.bom && m.line ? { line: m.line, bom: m.bom } : bomOf({ line: m.line as ProductLine, bom: "", fg: m.fg, mo: m.mo, placedMo: m.mo.split(/\s*\+\s*/)[0] })), component: m.component, stage: m.stage, units: of.shift === "day" ? m.madeDay : of.shift === "night" ? m.madeNight : m.madeDay + m.madeNight }));
  const boms = new Map(mine.flatMap((e) => { const at = bomOf(e); return at.bom ? [[dayKey(at.line, at.bom), at] as const] : []; }));
  const needs = new Map((await Promise.all([...boms].map(async ([key, b]) => { const one = await oneOrder(b.line, { bom: b.bom }, day); return one ? [[key, { ordered: one.rows.reduce((n, r) => n + r.required, 0), finished: one.rows.reduce((n, r) => n + r.made, 0), needs: one.needs }] as const] : []; }))).flat());
  return dayTreeOf({ day, rows: mine, made: units, needs, bomOf });
}
