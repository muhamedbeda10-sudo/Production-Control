import "server-only";
import { engineDeliveryRisk, engineStuckWork } from "@/lib/server/tracking";
import { riskCount } from "@/lib/tracking/deliveryRisk";
import { STUCK_PAPER_DAYS, stuckCount } from "@/lib/tracking/stuckWork";
import { canSee } from "@/lib/domain/access";
import { PRODUCT_LINES, isProductLine, type ProductLine } from "@/lib/domain/lines";
import { guarded, json } from "./result";
import type { ReadTool } from "./types";

// What needs watching before it goes wrong (#509, the assistant's ideas list): each read is the engine's own judgement,
// listed per line for the person's own Plan Tracker sight; the morning alert (lib/server/watchAlerts.ts) sends the same.

interface LineInput { line?: ProductLine }

/** The lines asked (one, or all) that the person's Plan Tracker sight opens. */
const linesSeen = (line: ProductLine | undefined, hidden: ReadonlySet<string>) => PRODUCT_LINES.filter((l) => (!line || l === line) && canSee(hidden, "tracker.read", l));
const LINE_INPUT = {
  schema: {
    type: "object" as const, additionalProperties: false as const,
    properties: { line: { type: "string" as const, enum: [...PRODUCT_LINES], description: "One line; all the person sees when left out." } },
  },
  access: "tracker.read" as const,
  parse: (raw: Record<string, unknown>) => (raw.line === undefined || isProductLine(raw.line) ? { line: raw.line as ProductLine | undefined } : "line is TR, LV or MB"),
};
const notOpened = (line: ProductLine | undefined) => ({ ok: false, text: line ? `The ${line} Plan Tracker is not opened for this person.` : "No line's Plan Tracker is opened for this person." });

export const getDeliveryRisk: ReadTool<LineInput> = {
  kind: "read",
  name: "get_delivery_risk",
  cacheable: true,
  title: "Checking the orders at risk of missing their due day",
  description:
    "The open orders that will miss their due day, judged by the tracking engine (ADR 0062): due within the next 3 working days and the line's projection finishes them after it (the projection = what the line still has to make up to and including the order, by plan rank, over the line's target a day). TR's due day is the weekly sheet in force; LV and MB the end of their plan month. An order already Delayed is not here (get_production_report parts delayed lists those); a line with no target a day is not judged. Per line TR, LV, MB, each order with planned, done, remaining, due, projected finish and a link to the Plan Tracker. Only the lines whose Plan Tracker the person sees.",
  ...LINE_INPUT,
  run: guarded(async (i, ctx) => {
    const lines = linesSeen(i.line, ctx.hidden);
    if (lines.length === 0) return notOpened(i.line);
    const risk = await engineDeliveryRisk();
    if (!risk) return { ok: true, text: "No production is recorded in the app yet." };
    const byLine = Object.fromEntries(lines.map((l) => [l, risk.byLine[l]]));
    const n = riskCount(risk, lines);
    return json(
      { asOf: risk.asOf, workdaysAhead: risk.workdays, atRisk: n, byLine, note: n ? "Each order's projected finish is the line's queue over its target a day; say so when you cite it." : "No open order is due within the window and projected late." },
      lines.flatMap((l) => risk.byLine[l]).slice(0, 20).map((o) => ({ label: `${o.line} ${o.mo}`, href: o.href })),
    );
  }, "check the orders at risk"),
};

export const getStuckWork: ReadTool<LineInput> = {
  kind: "read",
  name: "get_stuck_work",
  cacheable: true,
  title: "Checking the work that stopped",
  description:
    `The orders that stopped and where each waits: started, not finished, and no paper placed on them on their line's last ${STUCK_PAPER_DAYS} recorded days (a day off has no papers, so it never makes an order look stopped). waitsAt = the first making stage not done (TR: the component and stage, e.g. "Tank · Welding"; LV / MB: Punching, Bending or Painting), or "On hold" with the planner's note. lastPaper = the last day a paper was placed on it (null = none since the app records: it sits from before). An order not started yet is not here. Per line TR, LV, MB, each with a link to the Plan Tracker. Only the lines whose Plan Tracker the person sees. For why an order is late use get_production_report parts delayed; for one order's parts get its Parts window.`,
  ...LINE_INPUT,
  run: guarded(async (i, ctx) => {
    const lines = linesSeen(i.line, ctx.hidden);
    if (lines.length === 0) return notOpened(i.line);
    const s = await engineStuckWork();
    if (!s) return { ok: true, text: "No production is recorded in the app yet." };
    const n = stuckCount(s, lines);
    return json(
      { judgedOnPaperDays: Object.fromEntries(lines.map((l) => [l, s.paperDays[l]])), stopped: n, byLine: Object.fromEntries(lines.map((l) => [l, s.byLine[l]])) },
      lines.flatMap((l) => s.byLine[l]).slice(0, 20).map((o) => ({ label: `${o.line} ${o.mo}`, href: o.href })),
    );
  }, "check the work that stopped"),
};

export const WATCH_TOOLS = [getDeliveryRisk, getStuckWork] as const;
