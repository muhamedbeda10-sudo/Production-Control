// Meter-box parts made as several pieces a box (Beda's 16637 / 16639 cutting sheets 05-12: Hinge Cover qty 3 x, Glass
// holder 2 x; Beda 14-12, the 2.3 drawings: a Single meter box takes ONE glass holder, ADR 0093). The one table (#276):
// the engine counts the papers' pieces into the plan's boxes by it, the Plan Tracker shows a part's pieces by it. Pure;
// imported by the engine (docs/architecture.md: pure rules moved to lib/domain).

/** What an order made part by part is: a Double or Single meter box, or a USS panel. */
export type MbKind = "D" | "S" | "U";

/** A meter box made with the double box's parts (Beda 17-12, #1154): CT, Triple (the file writes "Tripple") or
 *  Modular MB. */
export const madeAsDmb = (product: unknown): boolean => /^(CT|TRIP+LE|MODULAR)\s*MB\b/i.test(String(product ?? "").trim());

/** The kind an order's product names: "DMB GI V2.3" a double, "SMB …" a single meter box (a CT / Triple / Modular MB
 *  a double, `madeAsDmb`), "USS" a USS panel; anything else (an LSS panel, a meter box whose product names none) has
 *  no kind. A meter box's parts are counted by its plan, not by this (#273), but for the pieces a kind takes apart
 *  (`perKind`). */
export function mbKindOfProduct(product: string | null | undefined): MbKind | null {
  const p = (product ?? "").toUpperCase();
  if (/(^|[^A-Z])DMB/.test(p) || madeAsDmb(p)) return "D";
  if (/(^|[^A-Z])SMB/.test(p)) return "S";
  if (/(^|[^A-Z])USS([^A-Z]|$)/.test(p)) return "U";
  return null;
}

/** Each such part: the Plan Tracker's part code, the meter-box plan's part name, the pieces one box takes, and a box
 *  kind that takes another number (#733: SMB 2.3, drawing 400-00-MB-00005, one glass holder 402-07-MB-00013). */
export interface MbPieces { part: string; planPart: string; perBox: number; perKind?: Partial<Record<MbKind, number>> }
export const MB_PIECES: readonly MbPieces[] = [
  { part: "HNG", planPart: "HNG COV", perBox: 3 },
  { part: "GLS", planPart: "Glass", perBox: 2, perKind: { S: 1 } },
];

/** The pieces one box of `kind` takes of an entry (no kind: the meter box's default). */
export const mbPiecesOf = (p: MbPieces | undefined, kind: MbKind | null = null): number =>
  (p && ((kind && p.perKind?.[kind]) ?? p.perBox)) ?? 1;

/** The pieces one box (of `kind`) takes of a meter-box plan part, by its name as the plan writes it (case aside); 1 for
 *  any other. */
export function mbPiecesOfPlanPart(name: unknown, kind: MbKind | null = null): number {
  const n = String(name ?? "").toLowerCase();
  return mbPiecesOf(MB_PIECES.find((p) => p.planPart.toLowerCase() === n), kind);
}
