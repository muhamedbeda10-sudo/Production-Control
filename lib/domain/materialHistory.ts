// MATERIAL's history — what each upload of the sheet did to each line of the
// table. The sheet is the tab's only source and it is changed between
// uploads, so a figure that moved has to be traceable: who uploaded the sheet
// that moved it, when, and what it read before. A revision keeps the line as
// it read before and after (its snapshot); these are the pure pieces: the
// snapshot, the line's name and the fields that differ between two snapshots.

import { FIELD_DP, formatFigure } from "./format";

export const MATERIAL_REVISION_ACTIONS = ["add", "update", "remove"] as const;
export type MaterialRevisionAction = (typeof MATERIAL_REVISION_ACTIONS)[number];

export const MATERIAL_ACTION_LABEL: Record<MaterialRevisionAction, string> = {
  add: "Added",
  update: "Changed",
  remove: "Removed",
};

/** The line's columns a revision keeps — the sheet's own figures and its
 *  identity. Its place in the sheet (sortOrder) and the stamps are not: a
 *  row moved down the sheet is not a changed figure. */
export interface MaterialSnapshot {
  bom: string;
  mo: string;
  partCode: string;
  partName: string;
  materialCode: string;
  material: string;
  thicknessMm: number;
  sheetSize: string;
  batch: string;
  units: number;
  sheetsPerUnit: number;
  actualPerUnit: number | null;
  sheetsUsed: number | null;
  producedQty: number | null;
  soi: string;
  mtr: string;
  weightKg: number | null;
  utilization: number | null;
  note: string | null;
}

export const SNAPSHOT_FIELDS = [
  "mo", "bom", "soi", "mtr", "partCode", "partName", "batch", "materialCode", "material", "thicknessMm", "sheetSize",
  "units", "sheetsPerUnit", "actualPerUnit", "sheetsUsed", "producedQty", "weightKg", "utilization", "note",
] as const satisfies readonly (keyof MaterialSnapshot)[];
type Field = (typeof SNAPSHOT_FIELDS)[number];

/** The fields as each line's sheet heads them (the panels' sheet names a few
 *  differently). */
const LABELS: Record<Field, string> = {
  mo: "MO", bom: "BOM", soi: "SOI", mtr: "MTR #", partCode: "Part code", partName: "Part name", batch: "Batch",
  materialCode: "Material code", material: "Material", thicknessMm: "Thickness (mm)", sheetSize: "Sheet size",
  units: "Units", sheetsPerUnit: "BOM / unit", actualPerUnit: "Actual / unit", sheetsUsed: "Actual for job",
  producedQty: "Produced", weightKg: "Weight (kg)", utilization: "Utilization", note: "Notes",
};
export function fieldLabel(field: Field): string {
  return LABELS[field];
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** A line as a revision keeps it — from a stored row, or from a revision's
 *  JSON read back (whatever it holds, the fields come out typed). */
export function materialSnapshot(row: Record<string, unknown>): MaterialSnapshot {
  return {
    bom: str(row.bom), mo: str(row.mo), partCode: str(row.partCode), partName: str(row.partName),
    materialCode: str(row.materialCode), material: str(row.material), thicknessMm: num(row.thicknessMm) ?? 0,
    sheetSize: str(row.sheetSize), batch: str(row.batch), units: num(row.units) ?? 0, sheetsPerUnit: num(row.sheetsPerUnit) ?? 0,
    actualPerUnit: num(row.actualPerUnit), sheetsUsed: num(row.sheetsUsed), producedQty: num(row.producedQty),
    soi: str(row.soi), mtr: str(row.mtr), weightKg: num(row.weightKg), utilization: num(row.utilization),
    note: typeof row.note === "string" && row.note !== "" ? row.note : null,
  };
}

/** The line's name in the history: what a person searches it by. */
export function materialLineLabel(s: Pick<MaterialSnapshot, "mo" | "bom" | "partCode" | "material" | "thicknessMm" | "sheetSize"> & { batch?: string }): string {
  return [s.mo, s.bom, s.partCode, s.batch ? `batch ${s.batch}` : "", s.material, `${s.thicknessMm} mm`, s.sheetSize].filter((x) => x && x !== "0 mm").join(" · ");
}

/** A value as the history shows it: a figure to the sheet's own four
 *  decimals, never rounded further; a blank as a dash. */
export function historyValue(v: string | number | null): string {
  if (v === null || v === "") return "—";
  if (typeof v === "number") return formatFigure(v, FIELD_DP.factor);
  return v;
}

export interface MaterialFieldChange {
  field: Field;
  label: string;
  from: string;
  to: string;
}

/** The fields that differ between the line before and after, in the
 *  sheet's order — empty when nothing a person reads changed. */
export function materialChanges(before: MaterialSnapshot, after: MaterialSnapshot): MaterialFieldChange[] {
  const out: MaterialFieldChange[] = [];
  for (const f of SNAPSHOT_FIELDS) {
    if (before[f] === after[f]) continue;
    out.push({ field: f, label: fieldLabel(f), from: historyValue(before[f]), to: historyValue(after[f]) });
  }
  return out;
}

/** What a line added or removed carried — its figures, blanks left out. */
export function materialFigures(s: MaterialSnapshot): { label: string; value: string }[] {
  const identity = new Set<Field>(["mo", "bom", "partCode", "batch", "material", "thicknessMm", "sheetSize"]);
  return SNAPSHOT_FIELDS.filter((f) => !identity.has(f) && s[f] !== null && s[f] !== "")
    .map((f) => ({ label: fieldLabel(f), value: historyValue(s[f]) }));
}
