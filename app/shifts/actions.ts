"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/server/auth";
import { canTypeAtt } from "@/lib/server/attTyping";
import { saveTypedAttendance, trackingInputs } from "@/lib/server/tracking";
import { attKeyOf, intakeVocab, typedAttCells, typedAttIssue, type TypedAtt } from "@/lib/tracking/intake";
import { factoryDayISO } from "@/lib/domain/dates";
import { userMessage } from "@/lib/server/errors";

// The Shifts page's attendance write: the day typed into the tracking engine's
// count (Beda 09-12 18:01: typed here or read with Read papers, one count).
// The old roster and department forms (ShiftEntry / DeptDayHours) are gone:
// nothing reads those tables as the source any more.

const PATHS = ["/shifts", "/tracker", "/"];

function revalidate() {
  for (const p of PATHS) revalidatePath(p);
}

export async function saveTypedAtt(input: { rows: TypedAtt[] }): Promise<{ ok: true; added: number; changed: number; cleared: number } | { ok: false; error: string }> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "You are not logged in — refresh the page." };
  const rows = Array.isArray(input?.rows) ? input.rows : [];
  if (!rows.length) return { ok: false, error: "Nothing to save." };
  if (rows.length > 60) return { ok: false, error: "Too many departments in one save — reload the page." };
  const inp = await trackingInputs();
  if (!inp) return { ok: false, error: "The tracking data is not loaded yet — try again in a minute." };
  const depts = intakeVocab(inp).depts, today = factoryDayISO(new Date());
  const n = (v: unknown) => (v === null ? null : Number(v));
  const clean = rows.map((r): TypedAtt => ({ date: String(r.date), shift: r.shift, dept: String(r.dept), present: n(r.present), absent: n(r.absent), overtime: n(r.overtime) }));
  const keys = new Set(clean.map((r) => attKeyOf(typedAttCells(r))));
  if (keys.size !== clean.length) return { ok: false, error: "A department is in the list twice — reload the page." };
  const bad = clean.map((r) => typedAttIssue(r, depts, today)).filter(Boolean);
  if (bad.length) return { ok: false, error: `Fix these first: ${bad.slice(0, 4).join("; ")}.` };
  const denied = clean.filter((r) => !canTypeAtt(user, r.dept)).map((r) => r.dept);
  if (denied.length) return { ok: false, error: `You do not record ${denied.join(", ")} — ask the admin.` };
  try {
    const res = await saveTypedAttendance(clean, { id: user.id, name: user.name ?? user.email ?? null });
    revalidate();
    return { ok: true, ...res };
  } catch (e) {
    return { ok: false, error: userMessage(e, "save the attendance") };
  }
}
