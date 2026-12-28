import "server-only";
import type { ProductLine } from "@/lib/domain/lines";
import { lackingOf, projectsOfMos } from "@/lib/tracking/cutPrograms";
import { byBom, dayKey, dayTreeOf, type DayTree } from "@/lib/tracking/dayTree";
import { factMadeOn } from "./facts";
import { oneOrder } from "./oneOrder";
import { planBomOf } from "./planBoms";
import { engineTracker, extraRowsOf, logRowsOf } from "./tracking";

// A day's production as a tree (#1398): the day's rows with where their pieces went, the whole units the day's facts
// took through each stage, and what each BoM's next unit waits for off its own page's read, put together by
// lib/tracking/dayTree.ts. Read by Records' "By BoM" and by the assistant.

export async function dayTree(day: string, of: { line?: ProductLine; shift?: "day" | "night" } = {}): Promise<DayTree | null> {
  const run = await engineTracker(day);
  if (!run) return null;
  const [read, extra, made] = await Promise.all([logRowsOf(day, (e) => !of.shift || e.shift.toLowerCase() === of.shift, day), extraRowsOf(day), factMadeOn(day)]);
  const bomOf = planBomOf(run, day), mine = read.flatMap((e) => byBom(e, bomOf)).filter((e) => !of.line || bomOf(e).line === of.line);
  const units = made.map((m) => ({ ...(m.bom && m.line ? { line: m.line, bom: m.bom } : bomOf({ line: m.line as ProductLine, bom: "", fg: m.fg, mo: m.mo, placedMo: m.mo.split(/\s*\+\s*/)[0] })), component: m.component, stage: m.stage, units: of.shift === "day" ? m.madeDay : of.shift === "night" ? m.madeNight : m.madeDay + m.madeNight }));
  const boms = new Map(mine.flatMap((e) => { const at = bomOf(e); return at.bom ? [[dayKey(at.line, at.bom), at] as const] : []; }));
  const needs = new Map((await Promise.all([...boms].map(async ([key, b]) => { const one = await oneOrder(b.line, { bom: b.bom }, day); return one ? [[key, { ordered: one.rows.reduce((n, r) => n + r.required, 0), finished: one.rows.reduce((n, r) => n + r.made, 0), needs: one.needs }] as const] : []; }))).flat());
  // a panel project counted by its cutting programs (ADR 0150): its cutting rows are programs, or whole units only compared
  const projectOfRow = (e: (typeof mine)[number]) => (e.stage.toLowerCase() === "cutting" ? projectsOfMos(run.programs, [e.mo, e.placedMo].filter(Boolean)).find((p) => p.from <= e.day) : undefined);
  const programLacks = new Map(mine.flatMap((e) => { const p = projectOfRow(e), at = bomOf(e); return p ? [[dayKey(at.line, at.bom), lackingOf(p).map((x) => ({ no: x.name, name: x.name, short: p.units + 1 - x.runs, done: x.runs, plan: p.needed ?? 0 }))] as const] : []; }));
  return dayTreeOf({ programOf: (e) => (!projectOfRow(e) ? null : e.placedOk ? "run" : e.went?.at === "already" ? "said" : null), programLacks, day, rows: [...mine, ...extra.filter((e) => (!of.shift || e.shift.toLowerCase() === of.shift) && (!of.line || e.line === of.line))], made: units, needs, bomOf });
}
