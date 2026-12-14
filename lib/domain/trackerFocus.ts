import type { ProductLine } from "./lines";

/** The Plan Tracker's quick statuses (the Status filter's picks besides Open / Closed / All): an order's own reading,
 *  from the engine's run (`trackerFocus` in lib/tracking/readiness.ts). */
export const QUICK_STATUSES = [
  { value: "delayed", label: "Delayed" }, { value: "started", label: "In progress" },
  { value: "idle", label: "Not started" }, { value: "missing", label: "Missing parts" },
  { value: "ready", label: "Ready to close" },
] as const;
export const isQuickStatus = (status: string) => QUICK_STATUSES.some((s) => s.value === status);

// The engine's stage of a component -> the tracker's Department pick it sits under. TX bending is cutting (D148); the
// LV / MB welding steps sit under Bending, as the LV tracker shows them.
const TR_DEPT: Record<string, string> = { Cutting: "Cut", Bending: "Cut", Welding: "Welding", "Shot Blasting": "ShotBlast", Painting: "Painting", Delivery: "Delivered" };
const SHOP_DEPT: Record<string, string> = { Cutting: "Punching", Pressing: "Punching", Bending: "Bending", Painting: "Painting", Delivery: "Delivered" };
export function trackerDeptOf(line: ProductLine, stage: string): string | null {
  if (line === "TR") return TR_DEPT[stage] ?? null;
  return SHOP_DEPT[stage] ?? (/weld|grind/i.test(stage) ? "Bending" : null);
}

/** The status token of "missing parts at that department": the same component and stage of the order miss a part. */
export const missingAt = (dept: string) => `missing@${dept}`;

/** Does an order's reading (`filters`) answer the Status filter, under the Departments picked? "Missing parts" with
 *  departments picked keeps only an order that misses a part at one of them (a welding shortage is no cutting one). */
export function matchesQuickStatus(filters: readonly string[] | undefined, status: string, depts: readonly string[] = []): boolean {
  if (!isQuickStatus(status)) return true;
  if (!filters) return false;
  if (status === "missing" && depts.length) return depts.some((d) => filters.includes(missingAt(d)));
  return filters.includes(status);
}
