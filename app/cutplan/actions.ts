"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requirePerm } from "@/lib/server/auth";
import { userMessage } from "@/lib/server/errors";
import { importPlannerPlan, plannerPlans, recordPlanCut, rematchMachines, sendActuals, actualsFor, syncPlanDailyLog, type PlannerPlanRow } from "@/lib/server/cutPlan";

// The Machine plan's writes. Bringing a plan in and sending its cuts back
// need cutplan.import; the pieces cut are Fabrication's record (cut.edit).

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
  if (!lineId) return { ok: false, error: "Invalid line." };
  if (!Number.isInteger(base) || base < 0) return { ok: false, error: "Reload the page and try again." };
  try {
    const r = await recordPlanCut({ lineId, qty, base, by: guard.user?.name ?? null });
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
  if (!id) return { ok: false, error: "Invalid plan." };
  try {
    const r = await syncPlanDailyLog(id, guard.user?.name ?? null);
    refresh();
    const head = r.logged ? `${loggedText(r.logged)}.` : "The Daily log already holds every complete unit.";
    return { ok: true, message: [head, ...r.notes].join(" · ") };
  } catch (e) {
    return { ok: false, error: userMessage(e, "bring the units to the Daily log") };
  }
}

export async function previewActuals(fd: FormData): Promise<{ ok: boolean; error?: string; cuts?: { model: string; mo: string; assy: string; cut: number; planned: number }[] }> {
  const guard = await requirePerm(IMPORT);
  if (guard.error) return { ok: false, error: guard.error };
  const id = idOf(fd, "planId");
  if (!id) return { ok: false, error: "Invalid plan." };
  try {
    const a = await actualsFor(id);
    // keyed as actualsPayload spells its rows (a missing SO or MO is "")
    const planned = new Map(a.rows.map((r) => [`${r.model}|${r.so ?? ""}|${r.mo ?? ""}|${r.assy}`, r.planned_units]));
    return { ok: true, cuts: a.cuts.map((c) => ({ model: c.model, mo: c.mo, assy: c.assy, cut: c.cut, planned: planned.get(`${c.model}|${c.so}|${c.mo}|${c.assy}`) ?? 0 })) };
  } catch (e) {
    return { ok: false, error: userMessage(e, "read the actual cuts") };
  }
}

export async function closePlan(fd: FormData): Promise<CutPlanActionResult> {
  const guard = await requirePerm(IMPORT);
  if (guard.error) return { ok: false, error: guard.error };
  const id = idOf(fd, "planId");
  if (!id) return { ok: false, error: "Invalid plan." };
  try {
    const r = await sendActuals(id, guard.user?.name ?? null);
    refresh();
    const open = Object.entries(r.open).filter(([, v]) => v > 0).map(([k, v]) => `${v} ${k}`).join(", ");
    return { ok: true, message: `Sent to Planning (${r.updated} row(s)). ${open ? `Left as backlog: ${open}.` : "Nothing left as backlog."}` };
  } catch (e) {
    return { ok: false, error: userMessage(e, "send the actual cuts") };
  }
}

/** Take a plan off the machines while nothing is cut on it (brought in by mistake). */
export async function removePlan(fd: FormData): Promise<CutPlanActionResult> {
  const guard = await requirePerm(IMPORT);
  if (guard.error) return { ok: false, error: guard.error };
  const id = idOf(fd, "planId");
  if (!id) return { ok: false, error: "Invalid plan." };
  const cuts = await prisma.partRecord.count({ where: { cutPlanLine: { cutPlanId: id } } });
  if (cuts > 0) return { ok: false, error: `${cuts} cut(s) are recorded on it — send its cuts to Planning instead.` };
  await prisma.cutPlan.deleteMany({ where: { id } });
  refresh();
  return { ok: true, message: "Taken off the machines." };
}
