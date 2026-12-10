"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser, hasPerm, hiddenTabsOf } from "@/lib/server/auth";
import { reviewLogChange, saveLogChange, type LogChange } from "@/lib/server/tracking";
import { canSeePath } from "@/lib/domain/tabs";
import { INTAKE_PERM } from "@/lib/tracking/intake";
import type { LogFix, MovedMo } from "@/lib/tracking/recordingLog";

// Fix / void on the Log (H4): never deletes. Review first (the MOs whose figures move), then Confirm, refused when the
// inputs moved since the review. The right: the one that records papers (report.record).

export type LogReview = { ok: true; at: number; rows: number; moved: MovedMo[] } | { ok: false; error: string };
export type LogSaved = { ok: true; rows: number } | { ok: false; error: string; stale?: boolean };

async function who(): Promise<{ error: string } | { by: { id: number; name: string | null } }> {
  const user = await getCurrentUser();
  if (!user) return { error: "You are not logged in: refresh the page." };
  if (!canSeePath(hiddenTabsOf(user), "/log") || !hasPerm(user, INTAKE_PERM)) return { error: "Fixing or voiding a record is not among your rights." };
  return { by: { id: user.id, name: user.name ?? user.email ?? null } };
}

const ids = (v: unknown): number[] => (Array.isArray(v) ? v.filter((x): x is number => Number.isInteger(x) && x > 0).slice(0, 500) : []);
const str = (v: unknown, max = 120) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** The change as the server takes it: every field checked here. */
function changeOf(input: unknown): LogChange | null {
  const o = (input ?? {}) as Record<string, unknown>;
  if (o.kind === "void" || o.kind === "restore") {
    const list = ids(o.ids);
    return list.length ? (o.kind === "void" ? { kind: "void", ids: list, reason: str(o.reason, 300) } : { kind: "restore", ids: list }) : null;
  }
  if (o.kind !== "fix" || !Number.isInteger(o.id)) return null;
  const f = (o.fix ?? {}) as Record<string, unknown>;
  const qty = Number(f.qty);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str(f.day)) || !Number.isFinite(qty) || qty < 0 || qty > 1_000_000) return null;
  const fix: LogFix = { day: str(f.day), shift: str(f.shift), stage: str(f.stage), machine: str(f.machine), fg: str(f.fg), part: str(f.part), qty, mo: str(f.mo), bom: str(f.bom) };
  if (!fix.stage) return null;
  return { kind: "fix", id: o.id as number, fix };
}

export async function reviewLog(input: unknown): Promise<LogReview> {
  const w = await who();
  if ("error" in w) return { ok: false, error: w.error };
  const change = changeOf(input);
  if (!change) return { ok: false, error: "Fill the row in: day, stage and a quantity of 0 or more." };
  if (change.kind === "void" && !change.reason) return { ok: false, error: "Say why it is voided." };
  const r = await reviewLogChange(change);
  if (!r) return { ok: false, error: "The report has no inputs yet." };
  if ("error" in r) return { ok: false, error: r.error };
  return { ok: true, ...r };
}

export async function saveLog(input: unknown, at: number, reason: string): Promise<LogSaved> {
  const w = await who();
  if ("error" in w) return { ok: false, error: w.error };
  const change = changeOf(input);
  if (!change || !Number.isFinite(at)) return { ok: false, error: "Review the change first." };
  const r = await saveLogChange(change, at, w.by, str(reason, 300));
  if ("stale" in r) return { ok: false, stale: true, error: "Something was recorded since the review: review it again." };
  if ("error" in r) return { ok: false, error: r.error };
  revalidatePath("/log");
  revalidatePath("/tracker");
  return { ok: true, rows: r.rows };
}
