import "server-only";
import { flag } from "@/lib/server/flags";

// Whether the AI reads files into the app for this account — the papers on the Plan Tracker's Read papers
// (app/api/report/read: the ONLY way production is recorded since D210), the weekly plan's Excel on the Orders
// Registry (app/api/ai/plan-import; by hand when off) and a plan file's columns when its layout changed (Plan
// orders, ADR 0028). The feature flag "aiImports" (Admin → Feature flags, ADR 0031; was AI_IMPORTS=1 on the
// server). The assistant's chat only reads, either way; nothing is saved before the person confirms.
export function aiImportsOn(user: { id: number; isOwner: boolean } | null): Promise<boolean> {
  return flag(user, "aiImports");
}

const TURN_ON = "ask the owner to turn on \"AI reads files\" in Admin → Feature flags";
export const AI_IMPORTS_OFF = `Reading files with the AI is turned off, so papers cannot be read and recorded here — ${TURN_ON}.`;
/** For a file the AI only helps with (a plan file's columns): the file can still go in by its usual layout. */
export const AI_FILES_OFF = `Reading files with the AI is turned off — ${TURN_ON}.`;
