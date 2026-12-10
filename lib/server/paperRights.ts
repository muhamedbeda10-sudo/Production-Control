import "server-only";
import type { User } from "@prisma/client";
import { hasPerm, hiddenTabsOf } from "@/lib/server/auth";
import { canSeePath, seesAnyTracker } from "@/lib/domain/tabs";
import { PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import { INTAKE_PERM } from "@/lib/tracking/intake";

/** The refusal of Read papers to whom may not record. */
export const NO_RECORDING = "Reading papers on the Plan Tracker is not among your rights.";

/** Whether someone records papers or fixes and voids what was recorded: the recording key and the screen it is done
 *  on. "/tracker": Read papers on the Plan Tracker bar (the read, the review checks, Confirm) — a Plan Tracker they see;
 *  Confirm also keeps each production row to recordLines. "/log": the Log's fix / void / put back. */
export function mayRecordPapers(user: User, screen: "/tracker" | "/log" = "/tracker"): boolean {
  if (!hasPerm(user, INTAKE_PERM)) return false;
  const hidden = hiddenTabsOf(user);
  return screen === "/log" ? canSeePath(hidden, "/log") : seesAnyTracker(hidden);
}

/** The lines someone records production rows on (audit PERM-2): those whose Plan Tracker they see. */
export function recordLines(user: User): ReadonlySet<ProductLine> {
  const hidden = hiddenTabsOf(user);
  return new Set(PRODUCT_LINES.filter((line) => canSeePath(hidden, "/tracker", line)));
}

/** Whether someone opens a kept paper (`/uploads/papers/…`): whom sees the Log, where every recording links its
 *  papers, or records papers on the Plan Tracker. */
export function mayOpenPapers(user: User): boolean {
  const hidden = hiddenTabsOf(user);
  return canSeePath(hidden, "/log") || (hasPerm(user, INTAKE_PERM) && seesAnyTracker(hidden));
}
