// An MO (the ERP's manufacturing order number) as the app reads it: one normalisation and one typed-MO rule (#287).
// The engine keeps its own match key (moKey in lib/tracking/engine/inputs/text.ts: lower case, every space gone), the
// way the plans' rows were always matched there; a change to that is a RULE (ADR 0003).

/** An MO as the plans keep it: a no-break space made plain, the outer spaces gone, upper case
 *  ("pf01/mo/45280 " -> "PF01/MO/45280"). Every reader that compares or stores an MO goes through it. */
export const normMo = (v: unknown): string => String(v ?? "").replace(/ /g, " ").trim().toUpperCase();

/** A typed MO: the short form the screens show ("45280", "45406-001") gets the plan's "PF01/MO/" back (a meter box's
 *  "SF01/MO/"); any other text is the MO as it is. */
export const typedMo = (v: unknown, prefix = "PF01"): string => {
  const m = normMo(v);
  return /^\d[\d-]*$/.test(m) ? `${prefix}/MO/${m}` : m;
};

/** Whether a normalised MO has the ERP's shape: a plant code, "/MO/", a number ("PF01/MO/45280", "SF01/MO/16637-001"). */
export const isMoNumber = (mo: string): boolean => /^[A-Z0-9]+\/MO\/[0-9A-Z-]+$/.test(mo);

/** An MO's own number, short, where a column has no room: "PF01/MO/35280" -> "35280". */
export const moShort = (mo: string): string => mo.slice(mo.lastIndexOf("/") + 1) || mo;
