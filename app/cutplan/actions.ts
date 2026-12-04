"use server";

import { revalidatePath } from "next/cache";
import { requirePerm } from "@/lib/server/auth";
import { userMessage } from "@/lib/server/errors";
import { SHIFT_REQUIRED, recordShift } from "@/lib/domain/recordingSlot";
import { importPlannerPlan, plannerPlans, removeMachinePlan, recordPlanCut, rematchMachines, syncPlanDailyLog, type PlannerPlanRow } from "@/lib/server/cutPlan";

// The Machine plan's writes. Bringing a plan in (or taking it off) needs
// cutplan.import; the pieces cut are Fabrication's record (cut.edit).

export interface CutPlanActionResult {
  ok: boolean;
  error?: string;
  message?: string;
}

const IMPORT = "cutplan.import";
const RECORD = "cut.edit";
// the record goes to the Daily log, which these read
const PATHS = ["/cutplan", "/handover", "/tracker", "/worklist/cut", "/"];
const refresh = () => PATHS.forEach((p) => revalidatePath(p));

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

export async function recordCut(fd: FormData): Promise<CutPlanActionResult & { cutPcs?: number }> {
  const guard = await requirePerm(RECORD);
  if (guard.error) return { ok: false, error: guard.error };
  const lineId = idOf(fd, "lineId");
  const qty = Number(String(fd.get("qty") ?? "").trim());
  const base = Number(fd.get("base"));
  const shift = recordShift(fd.get("shift"));
  if (!lineId) return { ok: false, error: "Invalid line." };
  if (!shift) return { ok: false, error: SHIFT_REQUIRED };
  if (!Number.isInteger(base) || base < 0) return { ok: false, error: "Reload the page and try again." };
  try {
    const r = await recordPlanCut({ lineId, qty, base, by: guard.user?.name ?? null, shift });
    refresh();
    const msg = [`${qty > 0 ? "+" : ""}${qty} recorded`];
    if (r.logged) msg.push(loggedText(r.logged));
    if (r.logNote) msg.push(r.logNote);
    return { ok: true, cutPcs: r.cutPcs, message: msg.join(" · ") };
  } catch (e) {
    return { ok: false, error: userMessage(e, "record the cut") };
  }
}

/** What a record or a sync did to the Daily log, as the person reads it. */
const loggedText = (n: number): string => (n > 0 ? `${n} complete unit(s) to the Daily log` : `${-n} unit(s) taken back off the Daily log`);

/** Bring the plan's complete units to the Daily log where they waited (an
 *  order on hold since released, a chain check since passed). */
export async function bringUnitsToDailyLog(fd: FormData): Promise<CutPlanActionResult> {
  const guard = await requirePerm(RECORD);
  if (guard.error) return { ok: false, error: guard.error };
  const id = idOf(fd, "planId");
  const shift = recordShift(fd.get("shift"));
  if (!id) return { ok: false, error: "Invalid plan." };
  if (!shift) return { ok: false, error: SHIFT_REQUIRED };
  try {
    const r = await syncPlanDailyLog(id, guard.user?.name ?? null, shift);
    refresh();
    const head = r.logged ? `${loggedText(r.logged)}.` : "The Daily log already holds every complete unit.";
    return { ok: true, message: [head, ...r.notes].join(" · ") };
  } catch (e) {
    return { ok: false, error: userMessage(e, "bring the units to the Daily log") };
  }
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
