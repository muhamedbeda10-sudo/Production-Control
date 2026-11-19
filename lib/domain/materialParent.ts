// The order a Material line belongs to. Every MO may carry a release
// ("-001"): a line filed on an order's base belongs to each of its releases.
// The sheet's Parent MO column (read before, kept on the line) names the
// order a part's MO was made under. Pure: no I/O.

const RELEASE = /-\d{3}$/;

/** An MO's name without its release: PF01/MO/46223-002 → PF01/MO/46223. */
export const moBase = (name: string) => name.trim().toUpperCase().replace(RELEASE, "");

/** Whether a line's order MO (`orderMo`) is this order (`mo`): the same MO,
 *  or — the line tied to the order as a whole — the base of its release. */
export function sameOrder(orderMo: string, mo: string): boolean {
  const o = orderMo.trim().toUpperCase(), m = mo.trim().toUpperCase();
  return !!o && (o === m || (moBase(o) === o && moBase(m) === o));
}

/** sameOrder against a set of order MOs at once, each look-up O(1). */
export function sameOrderAs(mos: Iterable<string>): (orderMo: string) => boolean {
  const own = new Set([...mos].map((m) => m.trim().toUpperCase()).filter(Boolean));
  const bases = new Set([...own].map(moBase));
  return (orderMo) => {
    const o = orderMo.trim().toUpperCase();
    return own.has(o) || (moBase(o) === o && bases.has(o));
  };
}
