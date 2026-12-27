// A report's chart block as the app's chart kit reads it (lib/domain/aiChart.ts: the forms, their limits, their
// defensive parse): the runner's grouped rows are written into the input each form takes, and the kit draws it as the
// chat's charts were drawn. Pure: the screen and the Excel file read the same input.

import { AI_CHART_LIMITS, AI_CHART_TYPES, OTHER_NAME, type AiChartType } from "@/lib/domain/aiChart";
import { inSlotOrder } from "./seriesSlots";

/** The forms a report offers: every form of the kit but the KPI row (a report has tiles for that). */
export const CHART_FORMS = AI_CHART_TYPES.filter((t) => t !== "kpi") as Exclude<AiChartType, "kpi">[];
export type ChartForm = (typeof CHART_FORMS)[number];

/** The forms the Excel file draws as its own charts (the rest go as a toned table); a pie is a doughnut there, as on the
 *  screen, and a funnel and a waterfall are bars laid out for it (#828). */
export const NATIVE_FORMS: readonly ChartForm[] = ["bar", "line", "area", "combo", "pie", "scatter", "radar", "funnel", "waterfall"];

/** What each form reads, for the catalogue (the API) and the checker. */
export const CHART_USE: Record<ChartForm, string> = {
  bar: "x = category, y = one value per series (or one value split by `series`); stacked / horizontal / targets.",
  line: "x = category (days in order), y = the series.",
  area: "x = category, y = the series; stacked.",
  combo: "x = category, y = the series: the first as bars, the rest as lines.",
  pie: "x = slice name, y = [its value]; a few slices only.",
  pareto: "x = cause, y = [count]: largest first with the running share.",
  histogram: "y = [the value whose spread is drawn] (x is ignored).",
  scatter: "x = point name, y = [x value, y value, size?]; series = group.",
  heatmap: "x = column, series = row, y = [value].",
  progress: "x = label, y = [value, target?].",
  funnel: "x = stage, y = [value], in the stages' order.",
  waterfall: "x = step, y = [change].",
  gantt: "x = row, y = [start day field, end day field]; series = group.",
  dumbbell: "x = item, y = [before, after].",
  radar: "x = measure axis (≥ 3), y = the series.",
  treemap: "x = part, y = [size]; series = group.",
  gauge: "x = label, y = [value, target?] (up to 6 dials).",
  boxplot: "x = group, y = [the value whose spread is drawn].",
  sankey: "x = from, series = to, y = [quantity].",
  calendar: "x = day (YYYY-MM-DD), y = [value].",
  control: "x = point (days in order), y = [value].",
};

type Row = Record<string, unknown>;
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const text = (v: unknown): string => (v === null || v === undefined ? "" : String(v));

export interface ChartInputOpts {
  form: ChartForm; title: string; unit?: string; x: string; y: string[]; labels: Record<string, string>; series?: string;
  stacked?: boolean | "percent"; horizontal?: boolean; showLabels?: boolean; curve?: string;
  targets?: { value: number; label: string }[];
}

/** The series names and the rows of a category chart: the y fields by their labels, or the first y split by `series`. */
export function seriesRows(rows: readonly Row[], o: Pick<ChartInputOpts, "x" | "y" | "labels" | "series">): { series: string[]; data: Row[] } {
  if (o.series) {
    const series: string[] = [], at = new Map<string, Row>();
    for (const r of rows) {
      const name = text(r[o.x]), s = text(r[o.series]) || "—";
      if (!series.includes(s)) series.push(s);
      const d = at.get(name) ?? { name };
      d[s] = (num(d[s]) ?? 0) + (num(r[o.y[0]]) ?? 0);
      at.set(name, d);
    }
    return { series: inSlotOrder(series), data: [...at.values()] };
  }
  const series = o.y.map((f) => o.labels[f] ?? f);
  return { series, data: rows.map((r) => ({ name: text(r[o.x]), ...Object.fromEntries(o.y.map((f, i) => [series[i], num(r[f])])) })) };
}

/** The things of a stack that keep a bar of their own, and the rest, summed as one: a stack of more than the palette has
 *  colours is still its whole. One rule for the screen and the Excel file. */
export function restOf(series: readonly string[], total: (s: string) => number, max: number = AI_CHART_LIMITS.series): { own: string[]; rest: string[] } {
  if (series.length <= max) return { own: [...series], rest: [] };
  const kept = new Set(series.filter((s) => s !== OTHER_NAME).map((s) => ({ s, n: Math.abs(total(s)) })).sort((a, b) => b.n - a.n).slice(0, max - 1).map((x) => x.s));
  return { own: series.filter((s) => kept.has(s)), rest: series.filter((s) => !kept.has(s)) };
}
export function foldRest({ series, data }: { series: string[]; data: Row[] }, max?: number): { series: string[]; data: Row[] } {
  const { own, rest } = restOf(series, (s) => data.reduce((n, d) => n + (num(d[s]) ?? 0), 0), max);
  if (!rest.length) return { series, data };
  return { series: [...own, OTHER_NAME], data: data.map((d) => ({ name: d.name, ...Object.fromEntries(own.filter((s) => s in d).map((s) => [s, d[s]])), ...(rest.some((s) => s in d) ? { [OTHER_NAME]: rest.reduce((n, s) => n + (num(d[s]) ?? 0), 0) } : {}) })) };
}

/** The kit's input of one chart (the JSON `parseAiChart` reads) from the block's rows. */
export function chartInputOf(rows: readonly Row[], o: ChartInputOpts): Row {
  const base = { type: o.form, title: o.title, unit: o.unit ?? "" };
  const v0 = o.y[0], v1 = o.y[1], v2 = o.y[2];
  const pairs = () => rows.map((r) => ({ name: text(r[o.x]), value: num(r[v0]), group: o.series ? text(r[o.series]) : "" }));
  switch (o.form) {
    case "bar": case "line": case "area": case "combo": case "dumbbell": case "radar": {
      const all = seriesRows(rows, o), { series, data } = o.stacked || o.form === "area" ? foldRest(all) : all;
      return { ...base, data, series, stacked: o.stacked ?? false, horizontal: o.horizontal ?? false, labels: o.showLabels ?? true, curve: o.curve, targets: o.targets ?? [] };
    }
    case "pie": {
      const { series, data } = seriesRows(rows, { ...o, y: [v0], series: undefined });
      return { ...base, data, series };
    }
    case "pareto": case "funnel": case "treemap":
      return { ...base, data: pairs() };
    case "waterfall":
      return { ...base, data: rows.map((r) => ({ name: text(r[o.x]), value: num(r[v0]) })) };
    case "histogram":
      return { ...base, values: rows.map((r) => num(r[v0])).filter((n) => n !== null) };
    case "boxplot": {
      const groups = new Map<string, number[]>();
      for (const r of rows) { const n = num(r[v0]); if (n !== null) groups.set(text(r[o.x]), [...(groups.get(text(r[o.x])) ?? []), n]); }
      return { ...base, data: [...groups].map(([name, values]) => ({ name, values })) };
    }
    case "scatter":
      return { ...base, xLabel: o.labels[v0] ?? v0, yLabel: o.labels[v1] ?? v1, points: rows.map((r) => ({ name: text(r[o.x]), x: num(r[v0]), y: num(r[v1]), size: v2 ? num(r[v2]) : null, group: o.series ? text(r[o.series]) : "" })) };
    case "heatmap": {
      const cols: string[] = [], rws: string[] = [], at = new Map<string, number>();
      for (const r of rows) {
        const c = text(r[o.x]), w = o.series ? text(r[o.series]) : (o.labels[v0] ?? v0);
        if (!cols.includes(c)) cols.push(c);
        if (!rws.includes(w)) rws.push(w);
        at.set(`${w}\u0000${c}`, (at.get(`${w}\u0000${c}`) ?? 0) + (num(r[v0]) ?? 0));
      }
      return { ...base, rows: rws, cols, values: rws.map((w) => cols.map((c) => at.get(`${w}\u0000${c}`) ?? 0)) };
    }
    case "progress": case "gauge":
      return { ...base, items: rows.map((r) => ({ label: text(r[o.x]), value: num(r[v0]), target: v1 ? num(r[v1]) : null })) };
    case "gantt":
      return { ...base, tasks: rows.map((r) => ({ row: text(r[o.x]), start: text(r[v0]), end: text(r[v1] ?? r[v0]), group: o.series ? text(r[o.series]) : "", label: text(r[o.x]) })) };
    case "sankey":
      return { ...base, links: rows.map((r) => ({ source: text(r[o.x]), target: o.series ? text(r[o.series]) : "", value: num(r[v0]) })) };
    case "calendar":
      return { ...base, days: rows.map((r) => ({ date: text(r[o.x]).slice(0, 10), value: num(r[v0]) })) };
    case "control":
      return { ...base, data: rows.map((r) => ({ name: text(r[o.x]), value: num(r[v0]) })) };
  }
}
