import "server-only";
import { engineDeliveryRisk } from "@/lib/server/tracking";
import { riskCount } from "@/lib/tracking/deliveryRisk";
import { canSee } from "@/lib/domain/access";
import { PRODUCT_LINES, isProductLine, type ProductLine } from "@/lib/domain/lines";
import { guarded, json } from "./result";
import type { ReadTool } from "./types";

// What needs watching before it goes wrong (#509, the assistant's ideas list): each read is the engine's own judgement,
// listed per line for the person's own Plan Tracker sight; the morning alert (lib/server/watchAlerts.ts) sends the same.

interface RiskInput { line?: ProductLine }

export const getDeliveryRisk: ReadTool<RiskInput> = {
  kind: "read",
  name: "get_delivery_risk",
  cacheable: true,
  title: "Checking the orders at risk of missing their due day",
  description:
    "The open orders that will miss their due day, judged by the tracking engine (ADR 0062): due within the next 3 working days and the line's projection finishes them after it (the projection = what the line still has to make up to and including the order, by plan rank, over the line's target a day). TR's due day is the weekly sheet in force; LV and MB the end of their plan month. An order already Delayed is not here (get_production_report parts delayed lists those); a line with no target a day is not judged. Per line TR, LV, MB, each order with planned, done, remaining, due, projected finish and a link to the Plan Tracker. Only the lines whose Plan Tracker the person sees.",
  schema: {
    type: "object", additionalProperties: false,
    properties: { line: { type: "string", enum: [...PRODUCT_LINES], description: "One line; all the person sees when left out." } },
  },
  access: "tracker.read",
  parse: (raw) => (raw.line === undefined || isProductLine(raw.line) ? { line: raw.line as ProductLine | undefined } : "line is TR, LV or MB"),
  run: guarded(async (i, ctx) => {
    const lines = PRODUCT_LINES.filter((l) => (!i.line || l === i.line) && canSee(ctx.hidden, "tracker.read", l));
    if (lines.length === 0) return { ok: false, text: i.line ? `The ${i.line} Plan Tracker is not opened for this person.` : "No line's Plan Tracker is opened for this person." };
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

export const WATCH_TOOLS = [getDeliveryRisk] as const;
