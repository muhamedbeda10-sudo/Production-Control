import "server-only";
import { orderHref, trackerHref } from "@/lib/domain/links";
import { withLine } from "@/lib/server/line";
import { getMasterTracker } from "@/lib/server/masterTracker";
import { getLvTracker } from "@/lib/server/lvTracker";
import { engineRows } from "./tracker";
import { canSeePath } from "@/lib/domain/tabs";
import { TRACKER_STAGE_ORDER, filterLvTracker, filterMasterTracker, lvStageStats, masterProgress, summaryStage, trackerItemStats, trackerTotals, type TrackerFilters } from "@/lib/domain/trackerSummary";
import { lvBottleneck, rowBottleneck } from "@/lib/domain/trackerView";
import type { ObjectSchema } from "@/lib/domain/aiInput";
import type { ReadTool } from "./types";

export const TRACKER_FILTER_SCHEMA: ObjectSchema = {
  type: "object", additionalProperties: false,
  properties: Object.fromEntries(["q", "month", "status", "progress", "urgent", "product", "family", "deptStage", "week"].map((key) => [key, {
    type: "string" as const, maxLength: 160,
    description: key === "status" ? "open, closed, hold or all; default open" : key === "progress" ? "complete, inprogress or notstarted (LV aliases: done, partial, none)" : key === "deptStage" ? "TR card scope: comma-separated Cut,Welding,Painting,Delivered; last selected stage wins" : key === "urgent" ? "yes; LV also accepts no" : key === "family" ? "LV only: PNL or MB" : key === "product" ? "LV product, exactly as registered" : key === "week" ? "The plan's week of the month (both lines): WEEK 2 (also takes orders spread over a range covering it, e.g. WEEK 1-3), a label as written such as DEC, or none for orders with no week" : "The tracker's filter value; month is its exact plan label, or — for TR orders without a month",
  }])),
};

interface Input { line?: "TR" | "LV"; usePageFilters?: boolean; filters?: TrackerFilters; detailLimit?: number }
const onTracker = (mo: string, line: "TR" | "LV") => orderHref({ mo, line });

// the Plan Tracker's rows as the screen has them: the tracking engine's plans (D208); the older loaders only while nothing
// is recorded in the app yet (the screen then shows none) or when the engine's run fails
const screenRows = {
  tr: async () => (await engineRows())?.tr ?? getMasterTracker(),
  lv: async () => (await engineRows())?.lv ?? getLvTracker(),
};

export function trackerSummaryTool(loaders = screenRows): ReadTool<Input> {
  return {
    kind: "read", cacheable: true, name: "get_tracker_summary", title: "Checking the production plan and priorities",
    description: "The monthly Plan Tracker's exact calculated totals, stage cards and progress bottlenecks for TR or LV. Uses the SAME filters and calculations as the screen, including OSP, excluded components and the core frame's shot blast. Use for plan summaries, totals, filtered orders and production-control priorities instead of re-creating completion with SQL. usePageFilters=true means the monthly tracker currently beside this chat; explicit filters override it. Totals cover ALL matching orders; attention is a bounded list, not the total. Bottlenecks describe progress, not proven causes of delay. No due-date forecast is included; use the worklists to investigate timing.",
    schema: { type: "object", additionalProperties: false, properties: {
      line: { type: "string", enum: ["TR", "LV"] }, usePageFilters: { type: "boolean" }, filters: TRACKER_FILTER_SCHEMA,
      detailLimit: { type: "integer", minimum: 1, maximum: 30 },
    } },
    async run(input, ctx) {
      const line = input.line ?? ctx.line ?? "TR";
      // each line's Plan Tracker is a screen of its own
      if (!canSeePath(ctx.hidden, "/tracker", line)) return { ok: false, text: `The ${line === "LV" ? "LV panels'" : "transformers'"} Plan Tracker is not opened for this person.` };
      let filters: TrackerFilters = {};
      if (input.usePageFilters) {
        if (!ctx.page || ctx.page.path !== "/tracker" || ctx.page.filters.view === "weekly") return { ok: false, text: "No monthly tracker is open. Specify the scope explicitly (the weekly plan is not summarised here)." };
        if (ctx.line && line !== ctx.line) return { ok: false, text: "The page belongs to the other production line. Specify filters explicitly instead of mixing the two scopes." };
        filters = Object.fromEntries(Object.keys(TRACKER_FILTER_SCHEMA.properties).flatMap((key) => key in ctx.page!.filters ? [[key, ctx.page!.filters[key]]] : []));
      }
      const checked = trackerFiltersFor(line, { ...filters, ...input.filters });
      if (typeof checked === "string") return { ok: false, text: checked };
      filters = checked;
      const limit = input.detailLimit ?? 12;
      const scope = { line, filters };
      const asOf = new Date().toISOString();
      if (line === "LV") {
        const all = await withLine("LV", () => loaders.lv());
        const rows = filterLvTracker(all, filters);
        const attention = [...rows].filter((r) => r.remaining > 0 || r.hold.onHold).sort(attentionOrder).slice(0, limit).map((r) => ({
          mo: r.mo, bom: r.bom, required: r.state.required, complete: r.complete, remaining: r.remaining,
          onHold: r.hold.onHold, urgent: r.urgent, bottleneck: lvBottleneck(r.state), href: onTracker(r.mo, "LV"),
        }));
        return { ok: true, text: JSON.stringify({ scope, asOf, totals: trackerTotals(rows, (r) => r.state.required), stages: lvStageStats(rows), attention, attentionTruncated: rows.filter((r) => r.remaining > 0 || r.hold.onHold).length > limit, note: `${emptyScope(rows.length)}Units are panels; completion is painting, not delivery. Attention is ordered by hold, urgency, then remaining quantity. No schedule lateness or root cause is inferred.` }), links: [{ label: "LV Plan Tracker", href: trackerHref(0, undefined, "LV") }, ...attention.map((r) => ({ label: `${r.mo} · ${r.bom}`, href: r.href }))] };
      }
      const all = await withLine("TR", () => loaders.tr());
      const rows = filterMasterTracker(all, filters);
      const attention = [...rows].filter((r) => r.remaining > 0 || r.hold.onHold || r.pendingQty).sort(attentionOrder).slice(0, limit).map((r) => ({
        mo: r.mo, bom: r.bom, required: r.required, complete: r.complete, remaining: r.remaining,
        onHold: r.hold.onHold, urgent: r.urgent, progress: masterProgress(r), bottleneck: rowBottleneck(r.required, r.items),
        pendingQuantityDecision: r.pendingQty, href: onTracker(r.mo, "TR"),
      }));
      return { ok: true, text: JSON.stringify({ scope, asOf, totals: trackerTotals(rows, (r) => r.required), components: trackerItemStats(rows, summaryStage(filters.deptStage)), attention, attentionTruncated: rows.filter((r) => r.remaining > 0 || r.hold.onHold || r.pendingQty).length > limit, note: `${emptyScope(rows.length)}Totals count complete transformer sets; component cards count pieces. OSP reduces in-house targets; CF finishes at shot blast. Attention is ordered by hold, urgency, then remaining sets. No schedule lateness or root cause is inferred.` }), links: [{ label: "Transformer Plan Tracker", href: trackerHref(0, "monthly", "TR") }, ...attention.map((r) => ({ label: `${r.mo} · ${r.bom}`, href: r.href }))] };
    },
  };
}
export const getTrackerSummary = trackerSummaryTool();

/** A tracker's filters checked for its line and put as its screen reads
 *  them (the other line's words for progress, its default status) — or what
 *  is wrong with them. */
export function trackerFiltersFor(line: "TR" | "LV", raw: TrackerFilters): TrackerFilters | string {
  const f = { ...raw };
  if (f.status && !["open", "closed", "hold", "all"].includes(f.status)) return "Status must be open, closed, hold or all.";
  if (f.urgent && !["yes", "no"].includes(f.urgent)) return "Urgency must be yes or no.";
  if (f.progress && !["complete", "inprogress", "notstarted", "done", "partial", "none"].includes(f.progress)) return "Unknown progress filter.";
  if (line === "LV") {
    if (f.deptStage) return "LV shows its four making stages; the transformer department filter does not apply.";
    if (f.family && !["PNL", "MB"].includes(f.family)) return "LV plan family must be PNL or MB.";
    f.progress = ({ complete: "done", inprogress: "partial", notstarted: "none" } as Record<string, string>)[f.progress ?? ""] ?? f.progress;
    f.status ||= "open";
    return f;
  }
  if (f.product || f.family || f.urgent === "no") return "Product, plan family and non-urgent-only are LV filters. Use the transformer's search/month/status/progress/urgent filters.";
  if (f.deptStage?.split(",").some((s) => !(TRACKER_STAGE_ORDER as readonly string[]).includes(s))) return "Unknown transformer department.";
  f.progress = ({ done: "complete", partial: "inprogress", none: "notstarted" } as Record<string, string>)[f.progress ?? ""] ?? f.progress;
  return f;
}

/** Zero orders is an empty scope, not finished work — said in so many words,
 *  so "0 remaining" is never read as "all done". */
function emptyScope(orders: number): string {
  return orders === 0 ? "No order matches these filters — the zeros are an empty scope, not finished work. " : "";
}

function attentionOrder(a: { mo: string; remaining: number; urgent: boolean; hold: { onHold: boolean } }, b: typeof a) {
  return Number(b.hold.onHold) - Number(a.hold.onHold) || Number(b.urgent) - Number(a.urgent) || b.remaining - a.remaining || a.mo.localeCompare(b.mo);
}
