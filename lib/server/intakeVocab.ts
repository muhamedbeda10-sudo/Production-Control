import "server-only";
import { engineTracker } from "@/lib/server/tracking";
import { intakeVocab, openOrdersOf, type IntakeVocab } from "@/lib/tracking/intake";
import type { TrackInputs } from "@/lib/tracking/engine";
import { fixPicks, type FixPicks } from "@/lib/tracking/recordingLog";

// Recording's lists from what is in force (FLOW-3, #267; ADR 0083): the MOs, BOMs and FGs of the orders open in the
// plans (TR, LV, MB; the Plan Tracker's run), the machines of the one machine list (the inputs' settings, ADR 0114),
// the parts of the components and the parts maps. Stages and departments are the engine's own (#347). A
// part that cannot be read is left out (the rest still checks).

export async function intakeVocabInForce(inp: TrackInputs): Promise<IntakeVocab> {
  const tracker = await engineTracker().catch(() => null);
  return intakeVocab(inp, { open: tracker ? openOrdersOf(inp, tracker) : undefined });
}

/** The Log's Fix form's lists (#904): the same orders in force, with their line, and the parts by line and by map. */
export async function fixPicksInForce(inp: TrackInputs): Promise<FixPicks> {
  const tracker = await engineTracker().catch(() => null);
  return fixPicks(inp, tracker ? openOrdersOf(inp, tracker) : []);
}
