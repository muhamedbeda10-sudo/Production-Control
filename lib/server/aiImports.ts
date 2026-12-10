import "server-only";

// Whether the AI reads files into the app — the papers on the Plan Tracker's
// Read papers (app/api/report/read: the ONLY way production is recorded since
// D210, so production needs AI_IMPORTS=1) and the weekly plan's Excel on the
// Orders Registry (app/api/ai/plan-import; by hand when off). Off unless
// AI_IMPORTS=1. The assistant's chat only reads, either way; nothing is saved
// before the person confirms.
export function aiImportsOn(): boolean {
  return process.env.AI_IMPORTS === "1";
}

export const AI_IMPORTS_OFF = "Reading files with the AI is turned off on the server, so papers cannot be read and recorded here — ask the admin to set AI_IMPORTS=1.";
