import "server-only";
import type { User } from "@prisma/client";
import { hasPerm, hiddenTabsOf } from "@/lib/server/auth";
import { canSeePath } from "@/lib/domain/tabs";
import { INTAKE_PERM } from "@/lib/tracking/intake";

/** Whether someone records papers (Read papers on the Plan Tracker bar: the read, the review checks, Confirm) or fixes
 *  and voids what was recorded (`/log`): the screen shown to them and the recording key. One rule for every way in. */
export function mayRecordPapers(user: User, screen: "/report" | "/log" = "/report"): boolean {
  return canSeePath(hiddenTabsOf(user), screen) && hasPerm(user, INTAKE_PERM);
}
