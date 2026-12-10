"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/server/auth";
import { canTypeAtt } from "@/lib/server/attTyping";
import { saveTypedAttendance, trackingInputs } from "@/lib/server/tracking";
import { attKeyOf, factoryNow, intakeVocab, typedAttCells, typedAttIssue, type AttSeen, type TypedAtt } from "@/lib/tracking/intake";
import { userMessage } from "@/lib/server/errors";

// The Shifts page's attendance write: the day typed into the tracking engine's
// count (Beda 09-12 18:01: typed here or read with Read papers, one count).
// The old roster and department forms (ShiftEntry / DeptDayHours) are gone:
// nothing reads those tables as the source any more.

const PATHS = ["/shifts", "/tracker", "/"];

function revalidate() {
  for (const p of PATHS) revalidatePath(p);
}

export async function saveTypedAtt(input: { rows: TypedAtt[] }): Promise<{ ok: true; added: number; changed: number; cleared: number } | { ok: false; error: string; stale?: boolean }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "You are not logged in — refresh the page." };
  const rows = Array.isArray(input?.rows) ? input.rows : [];
  if (!rows.length) return { ok: false, error: "Nothing to save." };
  if (rows.length > 60) return { ok: false, error: "Too many departments in one save — reload the page." };
  const inp = await trackingInputs();
  if (!inp) return { ok: false, error: "The tracking data is not loaded yet — try again in a minute." };
  const depts = intakeVocab(inp).depts, now = factoryNow(new Date());
  const n = (v: unknown) => (v === null ? null : Number(v));
  // the figures the form started from (DATA-12): the save is refused when they moved since
  const seen = (v: unknown): AttSeen | null => {
    if (v === null || typeof v !== "object") return null;
    const o = v as Record<string, unknown>, f = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
    return { present: f(o.present), absent: f(o.absent), overtime: f(o.overtime) };
  };
  const clean = rows.map((r): TypedAtt => ({ date: String(r.date), shift: r.shift, dept: String(r.dept), present: n(r.present), absent: n(r.absent), overtime: n(r.overtime), was: r.was === undefined ? undefined : seen(r.was) }));
  const keys = new Set(clean.map((r) => attKeyOf(typedAttCells(r))));
  if (keys.size !== clean.length) return { ok: false, error: "A department is in the list twice — reload the page." };
  const bad = clean.map((r) => typedAttIssue(r, depts, now)).filter(Boolean);
  if (bad.length) return { ok: false, error: `Fix these first: ${bad.slice(0, 4).join("; ")}.` };
  const denied = clean.filter((r) => !canTypeAtt(user, r.dept)).map((r) => r.dept);
  if (denied.length) return { ok: false, error: `You do not record ${denied.join(", ")} — ask the admin.` };
  try {
    const res = await saveTypedAttendance(clean, { id: user.id, name: user.name ?? user.email ?? null });
    if ("stale" in res) return { ok: false, stale: true, error: `${res.stale.join(", ")}: recorded by someone else since you opened the form (typed or from a paper). Nothing was saved: reload to see the figures now, then type again.` };
    revalidate();
    return { ok: true, ...res };
  } catch (e) {
    return { ok: false, error: userMessage(e, "save the attendance") };
  }
}
