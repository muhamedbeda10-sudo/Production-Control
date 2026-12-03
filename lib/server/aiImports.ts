import "server-only";

// Whether the AI reads files into the app — a plan's Excel on the Orders
// Registry (app/api/ai/plan-import), a photo or a daily report into the
// records (app/api/ai/read-output). Off unless AI_IMPORTS=1: the owner keeps
// every import manual for now (03-12) — the person picks the plan's kind,
// sheet and month or week, checks the dry run and presses Import. The
// assistant's chat only reads, either way; nothing imports on its own.
export function aiImportsOn(): boolean {
  return process.env.AI_IMPORTS === "1";
}

export const AI_IMPORTS_OFF = "Reading files with the AI is turned off — import by hand (AI_IMPORTS on the server turns it on).";
