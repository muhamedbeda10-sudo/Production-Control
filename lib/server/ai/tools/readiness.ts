import "server-only";
import { PRODUCT_LINES, isProductLine, type ProductLine } from "@/lib/domain/lines";
import { linesSeen } from "@/lib/server/watches";
import { engineAssemblyReadiness, engineDelivery, storedWeekPlanCheck } from "@/lib/server/tracking";
import { guarded, json } from "./result";
import type { ReadTool } from "./types";

// Assembly readiness and the Batch Balance (brief phase 3): the engine's whole kits per open order, the kits free for
// transfer, the first step holding the next kit back and each component's stage balance (lib/tracking/assemblyReadiness.ts).

interface ReadinessIn { line?: ProductLine; mo?: string; bom?: string; blocked_only?: boolean }

const MAX_ORDERS = 60;

export const getAssemblyReadiness: ReadTool<ReadinessIn> = {
  kind: "read", name: "get_assembly_readiness", title: "Checking the kits ready for assembly", cacheable: true, access: "tracker.read",
  description:
    "Per open order of TR, LV and MB (earliest due first): kits = whole units made (the engine's complete units), transferred = kits gone on (TR: supplied on the MTR; null for LV / MB, which record no transfer), free = kits made less transferred (nothing reserves kits in the app), the first step holding the next kit back (blocker: the component, the earliest stage of its route at the kits made — a later stage not started is not the cause —, the key parts short for the next kit and for the whole order by Parts #, the units that stage still owes, and releases = the kits the other components already allow beyond the kits made, 0 when another component holds the same kit), and the Batch Balance: each component's stages with plan, done (whole sets), left. Filter by line, an MO, a BoM, or blocked_only. Only the lines whose Plan Tracker the person sees.",
  schema: {
    type: "object", additionalProperties: false,
    properties: {
      line: { type: "string", enum: [...PRODUCT_LINES], description: "One line; all the person sees when left out." },
      mo: { type: "string", maxLength: 60, description: "One MO (its digits are enough)." },
      bom: { type: "string", maxLength: 60, description: "Every open order of one BoM." },
      blocked_only: { type: "boolean", description: "Only orders whose next kit is held back by one step that would release kits." },
    },
  },
  parse: (raw) => {
    if (raw.line !== undefined && !isProductLine(raw.line)) return "line is TR, LV or MB";
    return { line: raw.line as ProductLine | undefined, mo: typeof raw.mo === "string" ? raw.mo.trim() : undefined, bom: typeof raw.bom === "string" ? raw.bom.trim() : undefined, blocked_only: raw.blocked_only === true };
  },
  run: guarded(async (i, ctx) => {
    const lines = linesSeen(ctx.hidden, i.line);
    if (lines.length === 0) return { ok: false, text: i.line ? `The ${i.line} Plan Tracker is not opened for this person.` : "No line's Plan Tracker is opened for this person." };
    const r = await engineAssemblyReadiness(ctx.now);
    if (!r) return { ok: true, text: "No production is recorded in the app yet." };
    const want = (o: (typeof r.byLine)[ProductLine][number]) =>
      (!i.mo || o.mo.includes(i.mo)) && (!i.bom || o.bom.toLowerCase() === i.bom.toLowerCase()) && (!i.blocked_only || (o.blocker?.releases ?? 0) > 0);
    const orders = lines.flatMap((l) => r.byLine[l].filter(want));
    return json(
      { asOf: r.asOf, found: orders.length, orders: orders.slice(0, MAX_ORDERS), ...(orders.length > MAX_ORDERS ? { more: orders.length - MAX_ORDERS } : {}) },
      orders.slice(0, 20).map((o) => ({ label: `${o.line} ${o.mo}`, href: o.href })),
    );
  }, "read the kits ready for assembly"),
};

export const getExecutiveOverview: ReadTool<{ line?: ProductLine }> = {
  kind: "read", name: "get_executive_overview", title: "Reading the executive overview", cacheable: true, access: "tracker.read",
  description:
    "The Dashboard's Executive overview per line (brief phase 5, docs/kpi-dictionary.md), as of today: onTime = on-time to plan by quantity over the month to yesterday (TR: the weekly sheets' component oven days, each from the first sheet that dated it, met by the units painted or delivered by that day, oldest day first, each line capped; qtyDue, onTime, pct, lines, covered = lines met in full, unassessed = units of components with no such stage (the Core); null for LV / MB: no receipt source), overdue (open units of the Delayed orders, MOs, oldestDue), atRisk (open units due within 3 working days projected late, with unassessed = open units with no due day or no target), kits (balance due today .. riskTo against kits made and not transferred: need, ready, pct). pct null = nothing due.",
  schema: { type: "object", additionalProperties: false, properties: { line: { type: "string", enum: [...PRODUCT_LINES], description: "One line; all the person sees when left out." } } },
  parse: (raw) => (raw.line !== undefined && !isProductLine(raw.line) ? "line is TR, LV or MB" : { line: raw.line as ProductLine | undefined }),
  run: guarded(async (i, ctx) => {
    const lines = linesSeen(ctx.hidden, i.line);
    if (lines.length === 0) return { ok: false, text: "No line's Plan Tracker is opened for this person." };
    const d = await engineDelivery(ctx.now);
    if (!d) return { ok: true, text: "No production is recorded in the app yet." };
    return json({ ...d, lines: d.lines.filter((l) => lines.includes(l.line)) });
  }, "read the executive overview"),
};

export const getWeekPlanCheck: ReadTool<{ week?: number }> = {
  kind: "read", name: "get_week_plan_check", title: "Checking the weekly plan", cacheable: true, access: "tracker.read",
  description:
    "A TR weekly plan as stored (brief phase 8; the newest week imported when week is left out): rows = component rows (MO x CF / TC / TN / CB), mos, total = component targets of the week (the days' sum: a component target is not a finished transformer), days = per oven day its targets, off (a day off in the settings), cutDue (oven day less the 4-day cutting lead, moved back off a day off: a Friday becomes Thursday) and cutLate (cutting due before today); undated = components with a balance row only. weeks = the weeks imported. The same check shows on the propose_weekly_plan card before a file goes in, with what it changes and the orders it turns Delayed / at risk.",
  schema: { type: "object", additionalProperties: false, properties: { week: { type: "integer", minimum: 1, maximum: 99_999, description: "The weekly plan's number." } } },
  parse: (raw) => (raw.week !== undefined && !Number.isInteger(raw.week) ? "week is a whole number" : { week: raw.week as number | undefined }),
  run: guarded(async (i, ctx) => {
    if (!linesSeen(ctx.hidden, "TR").length) return { ok: false, text: "The TR Plan Tracker is not opened for this person." };
    const r = await storedWeekPlanCheck(i.week);
    return r ? json(r) : { ok: true, text: i.week ? `Weekly plan ${i.week} was not imported in the app.` : "No weekly plan is imported in the app yet." };
  }, "check the weekly plan"),
};

export const READINESS_TOOLS = [getAssemblyReadiness, getExecutiveOverview, getWeekPlanCheck] as const;
