import "server-only";
import { prisma } from "@/lib/db";
import { engineTracker } from "@/lib/server/tracking";
import { intakeVocab, openOrdersOf, type IntakeVocab } from "@/lib/tracking/intake";
import type { TrackInputs } from "@/lib/tracking/engine";

// Recording's lists from what is in force (FLOW-3, #267; ADR 0083): the MOs, BOMs and FGs of the orders open in the
// plans (TR, LV, MB; the Plan Tracker's run), the machines of Plant setup beside its paper machine names, the parts of
// the components, the parts maps and the library's cut parts. Stages and departments are the engine's own (#347). A
// part that cannot be read is left out (the rest still checks).

export async function intakeVocabInForce(inp: TrackInputs): Promise<IntakeVocab> {
  const [tracker, machines, cut] = await Promise.all([
    engineTracker().catch(() => null),
    prisma.machine.findMany({ where: { active: true }, select: { code: true, name: true }, orderBy: [{ sortOrder: "asc" }, { code: "asc" }] }).catch(() => []),
    prisma.libCutPart.findMany({ select: { partName: true }, distinct: ["partName"] }).catch(() => []),
  ]);
  return intakeVocab(inp, { open: tracker ? openOrdersOf(inp, tracker) : undefined, machines, libParts: cut.map((c) => c.partName) });
}
