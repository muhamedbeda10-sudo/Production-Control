import "server-only";
import { PRODUCT_LINES, isProductLine, type ProductLine } from "@/lib/domain/lines";
import { countOn, onLines } from "@/lib/tracking/watchList";
import { STUCK_PAPER_DAYS } from "@/lib/tracking/stuckWork";
import { RISK_WATCH, STUCK_WATCH, linesSeen, type Watch } from "@/lib/server/watches";
import { guarded, json } from "./result";
import type { ReadTool } from "./types";

// What needs watching before it goes wrong (#509, the assistant's ideas list): each read is the engine's own judgement
// (lib/server/watches.ts), listed per line for the person's own Plan Tracker sight; the morning alert sends the same.

interface LineInput { line?: ProductLine }

/** A watch as a read tool: the same frame (the lines seen, nothing recorded yet, a link per order), its own words. */
function watchTool<D>(w: Watch<D>, t: { name: string; title: string; description: string; extra?: (data: D, lines: readonly ProductLine[]) => Record<string, unknown> }): ReadTool<LineInput> {
  return {
    kind: "read", name: t.name, title: t.title, description: t.description, cacheable: true, access: "tracker.read",
    schema: { type: "object", additionalProperties: false, properties: { line: { type: "string", enum: [...PRODUCT_LINES], description: "One line; all the person sees when left out." } } },
    parse: (raw) => (raw.line === undefined || isProductLine(raw.line) ? { line: raw.line as ProductLine | undefined } : "line is TR, LV or MB"),
    run: guarded(async (i, ctx) => {
      const lines = linesSeen(ctx.hidden, i.line);
      if (lines.length === 0) return { ok: false, text: i.line ? `The ${i.line} Plan Tracker is not opened for this person.` : "No line's Plan Tracker is opened for this person." };
      const data = await w.read(ctx.now);
      if (!data) return { ok: true, text: "No production is recorded in the app yet." };
      const byLine = w.byLine(data);
      return json(
        { found: countOn(byLine, lines), byLine: onLines(byLine, lines), ...t.extra?.(data, lines) },
        lines.flatMap((l) => byLine[l]).slice(0, 20).map((o) => ({ label: `${o.line} ${o.mo}`, href: o.href })),
      );
    }, t.title.toLowerCase()),
  };
}
export const getDeliveryRisk = watchTool(RISK_WATCH, {
  name: "get_delivery_risk",
  title: "Checking the orders at risk of missing their due day",
  description:
    "The open orders that will miss their due day, judged by the tracking engine (ADR 0062): due within the next 3 working days and the line's projection finishes them after it (the projection = what the line still has to make up to and including the order, by plan rank, over the line's target a day). TR's due day is the weekly sheet in force; LV and MB the end of their plan month. An order already Delayed is not here (get_production_report parts delayed lists those); a line with no target a day is not judged. Per line TR, LV, MB, each order with planned, done, remaining, due, projected finish and a link to the Plan Tracker. Only the lines whose Plan Tracker the person sees. Say the projection is the line's queue over its target a day when you cite it.",
  extra: (r) => ({ asOf: r.asOf, workdaysAhead: r.workdays }),
});

export const getStuckWork = watchTool(STUCK_WATCH, {
  name: "get_stuck_work",
  title: "Checking the work that stopped",
  description:
    `The orders that stopped and where each waits (ADR 0063): started, not finished, and no paper placed on them on their line's last ${STUCK_PAPER_DAYS} recorded days (a day off has no papers, so it never makes an order look stopped). waitsAt = the first making stage not done (TR: the component and stage, e.g. "Tank · Welding"; LV / MB: Punching, Bending or Painting), or "On hold at …" with the planner's note. lastPaper = the last day a paper was placed on it (null = none since the app records: it sits from before). An order not started yet is not here. Per line TR, LV, MB, each with a link to the Plan Tracker. Only the lines whose Plan Tracker the person sees. For why an order is late use get_production_report parts delayed; for one order's parts its Parts window.`,
  extra: (s, lines) => ({ judgedOnPaperDays: Object.fromEntries(lines.map((x) => [x, s.paperDays[x]])) }),
});

export const WATCH_TOOLS = [getDeliveryRisk, getStuckWork] as const;
