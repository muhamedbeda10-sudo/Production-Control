"use server";

import { revalidatePath } from "next/cache";
import { action } from "@/lib/server/action";
import { importPlannerPlan, plannerPlans, removeMachinePlan, rematchMachines } from "@/lib/server/cutPlan";
import { noInput } from "@/lib/schemas/common";
import { bringInPlanSchema, machinePlanSchema } from "@/lib/schemas/cutPlan";

// The Machine plan's writes: bringing a plan in, putting its lines on their
// machines, taking it off (cutplan.import). The pieces cut are not typed here:
// the cutting papers tick the lines (Record papers, owner 10-12). Each write
// answers the sentence the screen shows.

const IMPORT = { can: "machinePlan.import" } as const;
const refresh = () => revalidatePath("/cutplan");

export const listPlannerPlans = action(noInput, IMPORT, () => plannerPlans(), "read Planning's plans");

export const bringInPlan = action(bringInPlanSchema, IMPORT, async ({ path }, { user }) => {
  const r = await importPlannerPlan(path, user.name ?? null);
  refresh();
  const parts = [`${r.lines} line(s) on the machines`];
  if (r.skipped) parts.push(`${r.skipped} row(s) without a day, machine or pieces left out`);
  if (r.missing.length) parts.push(`no machine set up for ${r.missing.join(", ")} — give a machine that plan code on Plant setup`);
  if (r.inactive.length) parts.push(`the machine with plan code ${r.inactive.join(", ")} is deactivated — activate it on Plant setup`);
  if (r.replaced.length) parts.push(`replaces ${r.replaced.join(", ")} (closed, read-only)`);
  if (r.carriedPcs) parts.push(`${r.carriedPcs} piece(s) already cut there count on its lines`);
  if (r.aheadPcs) parts.push(`${r.aheadPcs} piece(s) cut there are not in this plan (ahead)`);
  return parts.join(" · ");
}, "bring the plan in");

export const matchMachines = action(machinePlanSchema, IMPORT, async ({ planId }) => {
  const n = await rematchMachines(planId);
  refresh();
  return n ? `${n} line(s) put on their machine.` : "No machine set up yet for the lines without one.";
}, "put the lines on their machines");

/** Take a plan off the machines while nothing is cut on it (brought in by mistake). */
export const removePlan = action(machinePlanSchema, IMPORT, async ({ planId }) => {
  const back = await removeMachinePlan(planId);
  refresh();
  return back.length ? `Taken off the machines · ${back.join(", ")} open again.` : "Taken off the machines.";
}, "take the plan off");
