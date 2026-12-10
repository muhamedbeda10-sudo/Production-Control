import "server-only";
import type { User } from "@prisma/client";
import { hiddenTabsOf } from "@/lib/server/auth";
import { userCan, whoOf } from "@/lib/server/access";
import { canSee, linesFor } from "@/lib/domain/access";
import type { ProductLine } from "@/lib/domain/lines";

/** The refusal of Read papers to whom may not record. */
export const NO_RECORDING = "Reading papers on the Plan Tracker is not among your rights.";

/** Whether someone records papers or fixes and voids what was recorded (the matrix: lib/domain/access.ts).
 *  "/tracker": Read papers on the Plan Tracker bar (the read, the review checks, Confirm) — a Plan Tracker they see;
 *  Confirm also keeps each production row to recordLines. "/log": the Log's fix / void / put back. */
export function mayRecordPapers(user: User, screen: "/tracker" | "/log" = "/tracker"): boolean {
  return userCan(user, screen === "/log" ? "papers.fix" : "papers.record");
}

/** The lines someone records production rows on (audit PERM-2): those whose Plan Tracker they see. */
export const recordLines = (user: User): ReadonlySet<ProductLine> => new Set(linesFor(whoOf(user), "papers.record"));

/** Whether someone opens a kept paper (`/uploads/papers/…`): whom sees the Log, where every recording links its
 *  papers, or records papers on the Plan Tracker. */
export function mayOpenPapers(user: User): boolean {
  return canSee(hiddenTabsOf(user), "log.read") || userCan(user, "papers.record");
}
