// A department's day by component (#1333), its words over the bars. Apart from dayDepts.ts so that a page reads it
// without the engine. Pure.
/** A component of a department's day: whole units, or the pieces alone where the department counts no units of it (ADR 0129). */
export interface DeptPart { name: string; units: number | null; pieces: number; target: number | null }

export const orOf = (xs: readonly string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} or ${xs.at(-1)}`);
/** What a department's components came to, over its bars. */
export function deptTitle(parts: readonly DeptPart[]): string {
  const aimed = parts.filter((p) => p.target && p.units !== null), none = aimed.filter((p) => !p.units).map((p) => p.name.toLowerCase()), short = aimed.filter((p) => p.units! < p.target!);
  if (none.length === aimed.length && aimed.length) return "No whole unit of any component";
  if (none.length) return none.length > 3 ? `${none.length} components have no whole unit` : `No whole ${orOf(none)}`;
  if (short.length) return `${short[0].name} is the furthest under its target`;
  return aimed.length ? "Every component met its target" : "What each component made";
}
