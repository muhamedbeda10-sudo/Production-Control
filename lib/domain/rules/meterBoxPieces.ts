// Meter-box parts made as several pieces a box (Beda's 16637 / 16639 cutting sheets 05-12: Hinge Cover qty 3 x, Glass
// holder 2 x). The one table (#276): the engine counts the papers' pieces into the plan's boxes by it, the Plan Tracker
// shows a part's pieces by it. Pure; imported by the engine (docs/architecture.md: pure rules moved to lib/domain).

/** Each such part: the Plan Tracker's part code, the meter-box plan's part name, and the pieces one box takes. */
export const MB_PIECES = [
  { part: "HNG", planPart: "HNG COV", perBox: 3 },
  { part: "GLS", planPart: "Glass", perBox: 2 },
] as const;

/** The pieces one box takes of a meter-box plan part, by its name as the plan writes it (case aside); 1 for any other. */
export function mbPiecesOfPlanPart(name: unknown): number {
  const n = String(name ?? "").toLowerCase();
  return MB_PIECES.find((p) => p.planPart.toLowerCase() === n)?.perBox ?? 1;
}
