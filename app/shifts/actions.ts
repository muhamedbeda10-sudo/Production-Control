"use server";

import { revalidatePath } from "next/cache";
import { action } from "@/lib/server/action";
import { canTypeAtt } from "@/lib/server/attTyping";
import { UserError } from "@/lib/server/errors";
import { saveTypedAttendance, trackingInputs } from "@/lib/server/tracking";
import { attKeyOf, attendanceDeptNames, factoryNow, typedAttCells, typedAttIssue } from "@/lib/tracking/intake";
import { typedAttSchema } from "@/lib/schemas/shifts";

// The Shifts page's attendance write: the day typed into the tracking engine's
// count (Beda 09-12 18:01: typed here or read with Record papers, one count).
// The old roster and department forms (ShiftEntry / DeptDayHours) are gone:
// nothing reads those tables as the source any more.

const PATHS = ["/shifts", "/tracker", "/"];

function revalidate() {
  for (const p of PATHS) revalidatePath(p);
}

export const saveTypedAtt = action(typedAttSchema, "signedIn", async ({ rows: clean }, { user }) => {
  const inp = await trackingInputs();
  if (!inp) throw new UserError("The tracking data is not loaded yet — try again in a minute.", "error");
  const depts = attendanceDeptNames(inp), now = factoryNow(new Date());
  const keys = new Set(clean.map((r) => attKeyOf(typedAttCells(r))));
  if (keys.size !== clean.length) throw new UserError("A department is in the list twice — reload the page.");
  const bad = clean.map((r) => typedAttIssue(r, depts, now)).filter(Boolean);
  if (bad.length) throw new UserError(`Fix these first: ${bad.slice(0, 4).join("; ")}.`);
  const denied = clean.filter((r) => !canTypeAtt(user, r.dept)).map((r) => r.dept);
  if (denied.length) throw new UserError(`You do not record ${denied.join(", ")} — ask the admin.`, "forbidden");
  const res = await saveTypedAttendance(clean, { id: user.id, name: user.name ?? user.email ?? null });
  if ("papers" in res) throw new UserError(`${res.papers.join(", ")}: its attendance comes from its papers. Fix it on the paper (Log), not here.`, "stale");
  if ("stale" in res) throw new UserError(`${res.stale.join(", ")}: recorded by someone else since you opened the form (typed or from a paper). Nothing was saved: reload to see the figures now, then type again.`, "stale");
  revalidate();
  return res;
}, "save the attendance");
