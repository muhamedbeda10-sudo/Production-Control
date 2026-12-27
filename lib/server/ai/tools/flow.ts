import "server-only";
import { PRODUCT_LINES, isProductLine, type ProductLine } from "@/lib/domain/lines";
import { factoryDayISO, parseISODate } from "@/lib/domain/dates";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { linesSeen } from "@/lib/server/watches";
import { bottlenecksView, componentFinishView, forecastAccuracyView } from "@/lib/server/componentFlow";
import { weekRealityOf } from "@/lib/server/weekReality";
import { PACE_DAYS } from "@/lib/tracking/componentFlow";
import { DELAY_DAYS } from "@/lib/tracking/weekReality";
import { guarded, json } from "./result";
import type { ReadTool } from "./types";

// The component flow (#1109, ADR 0125): per component of TR, LV and MB, where work waits between stages, the day each
// open MO's component finishes at the floor's own pace, and how far those forecasts were from the real finish
// (lib/tracking/componentFlow.ts over the stored facts).

const LINE_PROP = { type: "string", enum: [...PRODUCT_LINES], description: "One line; all the person sees when left out." } as const;
const DAY_PROP = { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "A recorded day (YYYY-MM-DD); the newest when left out." } as const;
const MAX_ROWS = 120;
const noLine = (line?: ProductLine) => (line ? `The ${line} Orders page is not opened for this person.` : "No line's Orders page is opened for this person.");
const lineIn = (raw: Record<string, unknown>) => raw.line === undefined || isProductLine(raw.line);
const dayIn = (v: unknown) => v === undefined || (typeof v === "string" && parseISODate(v) !== null);
const cut = <T>(rows: T[]) => ({ found: rows.length, rows: rows.slice(0, MAX_ROWS), ...(rows.length > MAX_ROWS ? { more: rows.length - MAX_ROWS } : {}) });

export const getBottlenecks: ReadTool<{ line?: ProductLine; day?: string; component?: string }> = {
  kind: "read", name: "get_bottlenecks", title: "Checking where work waits between stages", cacheable: true, access: "tracker.read",
  description:
    `Per line x component x stage of TR, LV and MB on a recorded day: units waiting before the stage (done at the stage before and not at it, over the open MOs: from -> stage), the MOs they are on, the stage's pace (units a day over the line's last ${PACE_DAYS} recorded days; a component's own target when the papers give none, byTarget), daysToClear = waiting ÷ pace in working days (null when paperDays, the days of ofDays the stage made the component on, is under 4: too few papers to say), lastMoved = the last day the stage made the component, stalledSince = the oldest last move of the MOs waiting (null = none since the facts begin), worst = the component's bottleneck (the stage taking longest). Stages after the component's finish step (Delivery) are not counted.`,
  schema: { type: "object", additionalProperties: false, properties: { line: LINE_PROP, day: DAY_PROP, component: { type: "string", maxLength: 40, description: "One component (Tank, BODY, ENCLOSURE...)." } } },
  parse: (raw) => (!lineIn(raw) ? "line is TR, LV or MB" : !dayIn(raw.day) ? "day is YYYY-MM-DD" : { line: raw.line as ProductLine | undefined, day: raw.day as string | undefined, component: typeof raw.component === "string" ? raw.component.trim() : undefined }),
  run: guarded(async (i, ctx) => {
    const lines = linesSeen(ctx.hidden, i.line);
    if (!lines.length) return { ok: false, text: noLine(i.line) };
    const v = await bottlenecksView(i.day);
    if (!v) return { ok: true, text: "No production is recorded in the app yet." };
    return json({ asOf: v.asOf, ...cut(v.rows.filter((b) => lines.includes(b.line) && (!i.component || b.component.toLowerCase() === i.component.toLowerCase()))) });
  }, "read the bottlenecks"),
};

export const getComponentFinish: ReadTool<{ line?: ProductLine; day?: string; mo?: string; late_only?: boolean }> = {
  kind: "read", name: "get_component_finish", title: "Projecting each component's finish at the floor's pace", cacheable: true, access: "tracker.read",
  description:
    `Each open MO's component not finished on a recorded day (TR, LV, MB) with the day it is expected to finish: the one calculation every page reads (R035, ADR 0148). The line's work goes through its stations working day by working day at each station's pace (units a day over the line's last ${PACE_DAYS} recorded days): the orders with a paper in the last 3 recorded days first, then the begun, then the rest, in each the least left first; a unit passes one station a day. basis: "pace"; "target" = a station with papers on fewer than 4 of those days goes by the component's target; "few papers" or "no pace" = finish is null, because holdStage has too few papers or none to say. An order's expected finish is its last component's, not known while one of them is not. queue = units before it at the station that sets the day (holdStage). due = TR the component's last oven day on the weekly sheet in force (else the order's due day), LV / MB the plan month's end; lateBy = working days after due; late = expected after due. The alerts and KPIs keep the engine's Projected finish (get_delivery_risk). An expected day, never a promise.`,
  schema: { type: "object", additionalProperties: false, properties: { line: LINE_PROP, day: DAY_PROP, mo: { type: "string", maxLength: 60, description: "One MO (its digits are enough)." }, late_only: { type: "boolean", description: "Only the components projected after their due day." } } },
  parse: (raw) => (!lineIn(raw) ? "line is TR, LV or MB" : !dayIn(raw.day) ? "day is YYYY-MM-DD" : { line: raw.line as ProductLine | undefined, day: raw.day as string | undefined, mo: typeof raw.mo === "string" ? raw.mo.trim() : undefined, late_only: raw.late_only === true }),
  run: guarded(async (i, ctx) => {
    const lines = linesSeen(ctx.hidden, i.line);
    if (!lines.length) return { ok: false, text: noLine(i.line) };
    const v = await componentFinishView(i.day);
    if (!v) return { ok: true, text: "No production is recorded in the app yet." };
    const rows = v.rows.filter((r) => lines.includes(r.line) && (!i.mo || r.mo.includes(i.mo)) && (!i.late_only || r.late));
    return json({ asOf: v.asOf, paceDays: v.paceDays, ...cut(rows) }, rows.slice(0, 20).map((r) => ({ label: `${r.line} ${r.mo}`, href: r.href })));
  }, "project the components' finish"),
};

export const getForecastAccuracy: ReadTool<{ line?: ProductLine; from?: string; to?: string }> = {
  kind: "read", name: "get_forecast_accuracy", title: "Checking the finish forecasts against the real finish", cacheable: true, access: "tracker.read",
  description:
    "The components (TR, LV, MB) that finished from `from` to `to` (the first recorded day done at the finish step), each with the finish forecast (get_component_finish's) made 3 and 7 working days before from that day's facts: deviation = working days it really finished after the forecast (+ = later, - = earlier), within ±1 day; summary per line x component x horizon: finished, judged (a forecast was made), meanDeviation (bias), meanAbs and within1 (share). Default: the last 30 days to today.",
  schema: { type: "object", additionalProperties: false, properties: { line: LINE_PROP, from: DAY_PROP, to: DAY_PROP } },
  parse: (raw) => (!lineIn(raw) ? "line is TR, LV or MB" : !dayIn(raw.from) || !dayIn(raw.to) ? "from / to are YYYY-MM-DD" : { line: raw.line as ProductLine | undefined, from: raw.from as string | undefined, to: raw.to as string | undefined }),
  run: guarded(async (i, ctx) => {
    const lines = linesSeen(ctx.hidden, i.line);
    if (!lines.length) return { ok: false, text: noLine(i.line) };
    const to = i.to ?? factoryDayISO(ctx.now), from = i.from ?? addDaysISO(to, -30);
    const v = await forecastAccuracyView(from, to);
    if (!v) return { ok: true, text: "No production is recorded in the app yet." };
    return json({ from, to, summary: v.summary.filter((s) => lines.includes(s.line)), ...cut(v.checks.filter((c) => lines.includes(c.line))) });
  }, "check the forecasts"),
};

export const getWeekReality: ReadTool<{ day?: string; short_only?: boolean }> = {
  kind: "read", name: "get_week_reality", title: "Setting the weekly sheet beside what the plant does", cacheable: true, access: "tracker.read",
  description:
    `The transformers' weekly sheet in work beside what the plant really does (ADR 0144; Plans, The week). Per row (oven day | BoM, and | MO where a BoM has several orders; W<week>-balance = left from earlier weeks): left = components still to finish, fits = those finished by \`until\` (the last working day of the week that is running) by the one calculation of the expected finish (get_component_finish, R035), an order's oldest line first; null = not known, why: papers = a station with too few papers, made = its order has it finished already though the sheet still asks, noPart = its order holds no such component, noPlan = its order is on no month plan. finish = the component's expected finish and step = the station that sets it; end = the whole order's expected finish, what this week does not ask for counted too, with the component that comes last: the same day Orders shows. over = what does not fit by component (CF core frame, TC top cover, TN tank, CB cable box) and full station; unknown, made, noPart, offPlan = what is left for each of those reasons; delay.days = the middle days late of the units the MTR shows left in the last ${DELAY_DAYS} days. An expected day, never a promise; the sheet and the orders are not changed. TR only: LV and MB plans carry no week.`,
  schema: { type: "object", additionalProperties: false, properties: { day: { ...DAY_PROP, description: "A day (YYYY-MM-DD); today when left out." }, short_only: { type: "boolean", description: "Only the rows that do not fit whole." } } },
  parse: (raw) => (!dayIn(raw.day) ? "day is YYYY-MM-DD" : { day: raw.day as string | undefined, short_only: raw.short_only === true }),
  run: guarded(async (i, ctx) => {
    if (!linesSeen(ctx.hidden, "TR").length) return { ok: false, text: noLine("TR") };
    const r = await weekRealityOf(i.day ?? factoryDayISO(ctx.now));
    if (!r) return { ok: true, text: "No weekly sheet is in work on that day, or no production is recorded up to it." };
    const { rows, ...sums } = r;
    return json({ ...sums, ...cut(Object.entries(rows).filter(([, x]) => !i.short_only || x.fits === null || x.fits < x.left).map(([row, x]) => ({ row, ...x }))) });
  }, "read the week beside what the plant does"),
};

export const FLOW_TOOLS = [getBottlenecks, getComponentFinish, getForecastAccuracy, getWeekReality] as const;
