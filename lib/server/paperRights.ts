import "server-only";
import type { User } from "@prisma/client";
import { hasPerm, hiddenTabsOf } from "@/lib/server/auth";
import { canSeePath, seesAnyTracker } from "@/lib/domain/tabs";
import type { ProductLine } from "@/lib/domain/lines";
import { INTAKE_PERM } from "@/lib/tracking/intake";

/** Whether someone records papers or fixes and voids what was recorded: the recording key and the screen it is done
 *  on. "/tracker": Read papers on the Plan Tracker bar (the read, the review checks, Confirm) — a Plan Tracker they see,
 *  and, for `lines`, every one of those lines' (a production row is recorded only on a line whose sheet the person
 *  sees; audit PERM-2). "/log": the Log's fix / void / put back. One rule for every way in. */
export function mayRecordPapers(user: User, screen: "/tracker" | "/log" = "/tracker", lines: Iterable<ProductLine> = []): boolean {
  if (!hasPerm(user, INTAKE_PERM)) return false;
  const hidden = hiddenTabsOf(user);
  if (screen === "/log") return canSeePath(hidden, "/log");
  return seesAnyTracker(hidden) && [...lines].every((line) => canSeePath(hidden, "/tracker", line));
}

/** Whether someone opens a kept paper (`/uploads/papers/…`): whom sees the Log, where every recording links its
 *  papers, or records papers on the Plan Tracker. */
export function mayOpenPapers(user: User): boolean {
  return canSeePath(hiddenTabsOf(user), "/log") || mayRecordPapers(user);
}
