// A chart in the chat (#1419): the app's own chart kit over rows the app reads. The model says the shape and the columns
// and never sees or types a figure.

import type { Rows } from "./madeBook";
import { Refused } from "./ask";
import type { JsonSchema, ObjectSchema } from "@/lib/domain/aiInput";
import { AI_CHART_LIMITS as MOST, parseAiChart } from "@/lib/domain/aiChart";
import { PRODUCT_LINES } from "@/lib/domain/lines";
import { CHART_FORMS, CHART_USE, chartInputOf, type ChartForm } from "@/lib/domain/reports/charts";

export interface ChartIn {
  title: string; form: ChartForm; sql?: string; ask?: unknown; x: string; y: string[]; names?: string[]; series?: string; unit?: string;
  stacked?: boolean; sideways?: boolean;
}
/** Charts and maps under one answer. */
export const CHARTS_MOST = 4;

const obj = (properties: Record<string, JsonSchema>, required: string[]): ObjectSchema => ({ type: "object", additionalProperties: false, properties, required });
const str = (description: string, maxLength = 80): JsonSchema => ({ type: "string", description, maxLength });
export const chartSchema = (ask: ObjectSchema, long: number): ObjectSchema => obj({
  title: str("what it shows, without a figure"), form: { type: "string", enum: [...CHART_FORMS], description: CHART_FORMS.map((f) => `${f}: ${CHART_USE[f]}`).join(" ") },
  sql: { type: "string", maxLength: long, description: "its rows, as in look_up, in the order they are drawn" }, ask: { ...ask, description: "its rows, as in ask_rows, in place of sql" } as JsonSchema,
  x: str("a column of the rows"), y: { type: "array", minItems: 1, maxItems: MOST.series, items: str("a column of the rows") }, names: { type: "array", maxItems: MOST.series, items: str("what each y is called on the chart, in their order") },
  series: str("a column that splits the first y"), unit: str("such as pcs or hours", 20), stacked: { type: "boolean" }, sideways: { type: "boolean", description: "bars that lie, for long names" },
}, ["title", "form", "x", "y"]);
/** Two things of a chart drawn off `series`, each up to how many. */
const S_MOST: Partial<Record<ChartForm, number>> = { heatmap: MOST.heatRows, radar: MOST.overlapping, sankey: MOST.sankeyNodes };
/** The forms that draw one mark a row, by its name. */
const NAMED: readonly ChartForm[] = ["progress", "gauge", "funnel", "waterfall", "dumbbell", "control", "pie", "pareto"];
export const mapSchema: ObjectSchema = obj({ day: str("year-month-day, or the symbol of a day; the last recorded one when left out", 20), line: { type: "string", enum: [...PRODUCT_LINES], description: "one line alone; all of them when left out" } }, []);

/** How many things on x each form still reads well. */
const XY: readonly ChartForm[] = ["bar", "line", "area", "combo", "radar"];
const X_MOST: Partial<Record<ChartForm, number>> = { ...Object.fromEntries(XY.map((f) => [f, MOST.points])), progress: MOST.progress, funnel: MOST.funnel, waterfall: MOST.waterfall, radar: MOST.radarAxes, gauge: MOST.gauges, gantt: MOST.ganttRows, heatmap: MOST.heatCols, dumbbell: MOST.dumbbell, boxplot: MOST.boxGroups, control: MOST.control };

/** What the chart kit draws, checked: a chart that would lose rows or draw nothing is refused with what to change. */
export function chartOf(i: ChartIn, { columns, rows }: Rows, title: string, names: readonly string[], unit: string): string {
  if (!rows.length) throw new Refused("No row fits, so there is nothing to draw. Say so, or look at other days.");
  const by = new Map(columns.map((c) => [c.id, c]));
  for (const id of [i.x, ...i.y, ...(i.series ? [i.series] : [])]) if (!by.has(id)) throw new Refused(`There is no column "${id}". The columns are: ${columns.map((c) => c.id).join(", ")}.`);
  const figures = i.form === "gantt" ? [] : i.y;
  for (const id of figures) if (!rows.some((r) => typeof r[id] === "number")) throw new Refused(`"${id}" holds no figures to draw.`);
  if (["sankey", "heatmap"].includes(i.form) && !i.series) throw new Refused(`A ${i.form} takes series.`);
  if (i.form === "gantt" && !i.y.every((id) => by.get(id)!.format === "day")) throw new Refused("A gantt takes the start day and the end day as y.");
  const xs = new Set(rows.map((r) => String(r[i.x] ?? ""))).size, most = X_MOST[i.form];
  if (most && xs > most) throw new Refused(`A ${i.form} reads well up to ${most} on x, and there are ${xs}. Put them together, or take the first ones and say so in the title.`);
  const marks = i.form === "scatter" ? MOST.scatter : i.form === "gantt" ? MOST.tasks : i.form === "histogram" ? MOST.values : i.form === "sankey" ? MOST.sankeyLinks : 0;
  if (marks && rows.length > marks) throw new Refused(`A ${i.form} draws up to ${marks} rows, and there are ${rows.length}. Group them, or take the first ones and say so in the title.`);
  if (i.form === "calendar") {
    const months = rows.map((r) => /^(\d{4})-(\d{2})/.exec(String(r[i.x] ?? ""))).flatMap((m) => (m ? [Number(m[1]) * 12 + Number(m[2])] : [])), over = months.length ? Math.max(...months) - Math.min(...months) + 1 : 0;
    if (over > MOST.calendarMonths) throw new Refused(`A calendar draws up to ${MOST.calendarMonths} months, and these are ${over}. Take fewer days, or a line.`);
  }
  // without series a name that comes twice would be two marks of one name
  if (((!i.series && XY.includes(i.form)) || NAMED.includes(i.form)) && xs < rows.length) throw new Refused(`"${i.x}" comes more than once. Group the rows by it, or give series.`);
  const kinds = i.series ? new Set(rows.map((r) => String(r[i.series!] ?? ""))).size : i.y.length;
  if (XY.includes(i.form) && i.form !== "radar" && !i.stacked && i.form !== "area" && kinds > MOST.series) throw new Refused(`${kinds} series cannot be told apart. Take at most ${MOST.series}, or stacked.`);
  const side = S_MOST[i.form];
  if (side && kinds > side) throw new Refused(`A ${i.form} draws up to ${side} in series, and there are ${kinds}. Take the first ones and say so in the title, or another form.`);
  if (i.form === "sankey") { const ends = new Set(rows.flatMap((r) => [String(r[i.x] ?? ""), String(r[i.series!] ?? "")])).size; if (ends > MOST.sankeyNodes) throw new Refused(`A sankey draws up to ${MOST.sankeyNodes} places, and there are ${ends}. Group the small ones.`); }
  // a mark with no figure, or a share below nothing, would be left out of the drawing
  const needs = ["scatter", "dumbbell"].includes(i.form) ? i.y.slice(0, 2) : NAMED.includes(i.form) || ["treemap", "sankey", "heatmap", "histogram", "boxplot", "calendar"].includes(i.form) ? i.y.slice(0, 1) : [];
  const bare = rows.filter((r) => needs.some((id) => typeof r[id] !== "number")).length;
  if (bare) throw new Refused(`${bare} rows have no figure for ${needs.join(" or ")}. Leave them out and say so.`);
  if (["pie", "pareto", "treemap"].includes(i.form) && rows.some((r) => (r[i.y[0]] as number) < 0)) throw new Refused(`A ${i.form} draws no figure below zero. Take bars.`);
  const labels = Object.fromEntries(i.y.map((id, k) => [id, names[k] ?? by.get(id)!.label.replace(/_/g, " ")]));
  // a share is drawn as the percentage it is read as
  const shares = i.y.filter((id) => by.get(id)!.format === "pct"), drawn = shares.length ? rows.map((r) => ({ ...r, ...Object.fromEntries(shares.map((id) => [id, typeof r[id] === "number" ? Math.round((r[id] as number) * 1000) / 10 : r[id]])) })) : rows;
  const input = JSON.stringify(chartInputOf(drawn, { form: i.form, title, unit: unit || (shares.length === i.y.length ? "%" : ""), x: i.x, y: i.y, labels, series: i.series, stacked: i.stacked, horizontal: i.sideways }));
  const checked = parseAiChart(input);
  if ("error" in checked) throw new Refused(`It cannot be drawn: ${checked.error}`);
  // a flow back to where it came from cannot be laid out, and is no part of the drawing
  if (checked.type === "sankey") {
    const all = rows.reduce((n, r) => n + Math.max(0, typeof r[i.y[0]] === "number" ? (r[i.y[0]] as number) : 0), 0), shown = checked.links.reduce((n, l) => n + l.value, 0);
    if (Math.abs(all - shown) > Math.max(1, all / 1000)) throw new Refused("Some of these flows go back to where they came from, and a sankey cannot draw them. Leave them out and say so, or take another form.");
  }
  return input;
}
