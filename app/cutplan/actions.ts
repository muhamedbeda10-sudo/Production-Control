"use server";

import { revalidatePath } from "next/cache";
import { requirePerm } from "@/lib/server/auth";
import { userMessage } from "@/lib/server/errors";
import { importPlannerPlan, plannerPlans, removeMachinePlan, rematchMachines, type PlannerPlanRow } from "@/lib/server/cutPlan";

// The Machine plan's writes: bringing a plan in, putting its lines on their
// machines, taking it off (cutplan.import). The pieces cut are not typed here:
// the cutting papers tick the lines (Read papers, owner 10-12).

export interface CutPlanActionResult {
  ok: boolean;
  error?: string;
  message?: string;
}

const IMPORT = "cutplan.import";
const refresh = () => revalidatePath("/cutplan");

const idOf = (fd: FormData, k: string) => {
  const n = Number(fd.get(k));
  return Number.isInteger(n) && n > 0 ? n : null;
};

export async function listPlannerPlans(): Promise<{ ok: boolean; error?: string; plans?: PlannerPlanRow[] }> {
  const guard = await requirePerm(IMPORT);
  if (guard.error) return { ok: false, error: guard.error };
  try {
    return { ok: true, plans: await plannerPlans() };
  } catch (e) {
    return { ok: false, error: userMessage(e, "read Planning's plans") };
  }
}

export async function bringInPlan(fd: FormData): Promise<CutPlanActionResult> {
  const guard = await requirePerm(IMPORT);
  if (guard.error) return { ok: false, error: guard.error };
  const path = String(fd.get("path") ?? "").trim();
  if (!path) return { ok: false, error: "Pick a plan." };
  try {
    const r = await importPlannerPlan(path, guard.user?.name ?? null);
    refresh();
    const parts = [`${r.lines} line(s) on the machines`];
    if (r.skipped) parts.push(`${r.skipped} row(s) without a day, machine or pieces left out`);
    if (r.missing.length) parts.push(`no machine set up for ${r.missing.join(", ")} — give a machine that plan code on Plant setup`);
    if (r.inactive.length) parts.push(`the machine with plan code ${r.inactive.join(", ")} is deactivated — activate it on Plant setup`);
    if (r.replaced.length) parts.push(`replaces ${r.replaced.join(", ")} (closed, read-only)`);
    if (r.carriedPcs) parts.push(`${r.carriedPcs} piece(s) already cut there count on its lines`);
    if (r.aheadPcs) parts.push(`${r.aheadPcs} piece(s) cut there are not in this plan (ahead)`);
    return { ok: true, message: parts.join(" · ") };
  } catch (e) {
    return { ok: false, error: userMessage(e, "bring the plan in") };
  }
}

export async function matchMachines(fd: FormData): Promise<CutPlanActionResult> {
  const guard = await requirePerm(IMPORT);
  if (guard.error) return { ok: false, error: guard.error };
  const id = idOf(fd, "planId");
  if (!id) return { ok: false, error: "Invalid plan." };
  const n = await rematchMachines(id);
  refresh();
  return { ok: true, message: n ? `${n} line(s) put on their machine.` : "No machine set up yet for the lines without one." };
}

/** Take a plan off the machines while nothing is cut on it (brought in by mistake). */
export async function removePlan(fd: FormData): Promise<CutPlanActionResult> {
  const guard = await requirePerm(IMPORT);
  if (guard.error) return { ok: false, error: guard.error };
  const id = idOf(fd, "planId");
  if (!id) return { ok: false, error: "Invalid plan." };
  try {
    const back = await removeMachinePlan(id);
    refresh();
    return { ok: true, message: back.length ? `Taken off the machines · ${back.join(", ")} open again.` : "Taken off the machines." };
  } catch (e) {
    return { ok: false, error: userMessage(e, "take the plan off") };
  }
}
