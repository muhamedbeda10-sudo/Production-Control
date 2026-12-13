import "server-only";
import { prisma } from "@/lib/db";
import { engineTracker } from "@/lib/server/tracking";
import { intakeVocab, openOrdersOf, type IntakeVocab } from "@/lib/tracking/intake";
import type { TrackInputs } from "@/lib/tracking/engine";

// Record papers' lists from what is in force (FLOW-3, #267): the MOs, BOMs and FGs of the orders open in the plans (TR, LV,
// MB; the Plan Tracker's run), the machines of Plant setup beside the Lists'. Stages and departments are the engine's
// own (#347), parts the Lists': they are what it counts by. A part that cannot be read falls back to the Lists alone.

export async function intakeVocabInForce(inp: TrackInputs): Promise<IntakeVocab> {
  const [tracker, machines] = await Promise.all([
    engineTracker().catch(() => null),
    prisma.machine.findMany({ where: { active: true }, select: { code: true, name: true }, orderBy: [{ sortOrder: "asc" }, { code: "asc" }] }).catch(() => []),
  ]);
  return intakeVocab(inp, { open: tracker ? openOrdersOf(inp, tracker) : undefined, machines });
}
