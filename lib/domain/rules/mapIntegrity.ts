/** A malformed component cannot be shortened to just its valid rows. That
 * could turn an incomplete kit into a unit. Preserve the other components. */
interface MapInput { model: unknown; component: unknown; partNo: unknown; pcs: unknown }
export function invalidComponents(rows: readonly MapInput[]) {
  const seen = new Set<string>();
  const invalid = new Set<string>();
  for (const row of rows) {
    const model = String(row.model ?? "").trim().toLowerCase();
    const component = String(row.component ?? "").trim().toLowerCase();
    if (!model || !component || (model === "model" && component === "component")) continue;
    const k = model + "|" + component;
    const id = k + "|" + row.partNo;
    if (typeof row.partNo !== "number" || !Number.isSafeInteger(row.partNo) || row.partNo <= 0 ||
        typeof row.pcs !== "number" || !Number.isFinite(row.pcs) || row.pcs <= 0 || seen.has(id)) invalid.add(k);
    seen.add(id);
  }
  return invalid;
}
