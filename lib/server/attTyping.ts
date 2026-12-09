import "server-only";
import type { User } from "@prisma/client";
import { hasPerm } from "@/lib/server/auth";
import { shiftPermKey } from "@/lib/domain/permissions";
import { INTAKE_PERM } from "@/lib/tracking/intake";
import { ATT_ROSTER } from "@/lib/tracking/oldTracker";

/** Who may type a sheet department's attendance on Shifts (Beda 09-12 18:01): whoever records papers, or whoever records
 *  that department's shifts (the old roster department the sheet's name maps to). */
export function canTypeAtt(user: User, dept: string): boolean {
  if (hasPerm(user, INTAKE_PERM)) return true;
  const roster = ATT_ROSTER[dept.toLowerCase()];
  return !!roster && hasPerm(user, shiftPermKey(roster));
}
