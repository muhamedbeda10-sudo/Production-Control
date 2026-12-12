import "server-only";
import { canSee } from "@/lib/domain/access";
import { compareWeekPlansNow } from "@/lib/server/weekPlans";
import { guarded, json } from "./result";
import type { ReadTool } from "./types";

// The TR week's cutting plan against the planning department's weekly sheet (#527): what each asks of every MO's
// component, and why they differ where the app knows (lib/domain/weekPlanCompare.ts).

interface CompareInput { week?: number; plan_id?: number }

export const compareWeekPlans: ReadTool<CompareInput> = {
  kind: "read", cacheable: true, name: "compare_week_plans", title: "Comparing the week's cutting plan with the weekly sheet",
  access: "machinePlan.read",
  description:
    "The plan on the machines (Machine plan, the accepted cutting plan) against the planning department's weekly sheet (the TR weekly plan imported on Orders, as the planner reads it), per MO and component (CF, TC, TN, CB): sheet = the units the sheet asks for the week (its oven days and the balance it carries), added = the backlog the app adds from earlier sheets (ADR 0049), planned = what the plan cuts (an order the plan cuts by its BoM takes its share of the BoM's units, the order the sheet needs first first; such a share has no cutting day of its own), firstOven / lastCut days, kind (same, less, more, notPlanned, notOnSheet) and why where the app knows: the BoM has no cut parts in the Planning library, already cut to date on the Plan Tracker, backlog the app adds, cut on or after the first oven day, no Parts Map. A reason the app does not know (a laser down, a plate no active laser cuts, the planner's priorities) is not given: say so and point to the plan's release check (get_planner_plan). Needs the transformers' Plan Tracker too. Rows that differ are listed; the same ones counted. week = the sheet's week number (else the newest sheet starting by the plan's last day; a note says when the plan's days fall outside the sheet's week); plan_id = a Machine plan's id (else the one Machine plan opens on). Transformers only: the LV panels and meter boxes have no cutting plan yet (#507).",
  schema: {
    type: "object", additionalProperties: false,
    properties: { week: { type: "integer", minimum: 1, maximum: 53 }, plan_id: { type: "integer", minimum: 1 } },
  },
  run: guarded(async (i, ctx) => {
    // the answer carries the sheet's units and the Plan Tracker's cut to date: the TR Plan Tracker's sight too
    if (!canSee(ctx.hidden, "tracker.read", "TR")) return { ok: false, text: "This comparison reads the transformers' Plan Tracker, which is not opened for this person." };
    const c = await compareWeekPlansNow(i.week, i.plan_id);
    if (typeof c === "string") return { ok: false, text: c };
    return json(
      { week: c.week, sheet: c.sheet, plan: c.plan, ...(c.sameWeek ? {} : { note: "The plan's cutting days do not fall in this sheet's week: name the week or the plan that belong together." }), counts: c.counts, differ: c.rows.filter((r) => r.kind !== "same"), lines: "TR only" },
      [{ label: `Machine plan ${c.plan.name}`, href: `/cutplan?plan=${c.plan.id}` }, { label: "Orders", href: "/orders" }],
    );
  }, "compare the week's plans"),
};

export const WEEK_PLAN_TOOLS = [compareWeekPlans] as const;
