// Actual against plan (ADR 0132, #1269): one way of drawing it on every report, on the screen and in its Excel file. Solid =
// actual, an empty outline = the plan, the difference a signed figure in green or red. Pure: words and shares only.

export interface AgainstRow { label: string; actual: number | null; plan: number | null }
/** Which side of the plan is good: `less` for stops, scrap, days late. */
export type Better = "more" | "less";

export const metOf = (r: Pick<AgainstRow, "actual" | "plan">, better: Better = "more"): boolean | null =>
  r.actual === null || r.plan === null ? null : better === "less" ? r.actual <= r.plan : r.actual >= r.plan;

const names = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/** What the rows show, in one sentence ("Transformers met the target; LV panels and Meter boxes did not"); empty when no
 *  row can be judged. It says only what the figures say: no cause, no word on what is not recorded but that it is not. */
export function findingOf(rows: readonly AgainstRow[], better: Better = "more", plan = "target"): string {
  const verb = better === "less" ? "stayed within" : "met", the = `the ${plan}`;
  const yes = rows.filter((r) => metOf(r, better) === true).map((r) => r.label), no = rows.filter((r) => metOf(r, better) === false).map((r) => r.label);
  const n = yes.length + no.length;
  if (!n) return "";
  const missing = rows.filter((r) => r.actual === null && r.plan !== null).map((r) => r.label);
  const tail = missing.length ? (missing.length < 4 ? `; ${names(missing)} not recorded` : `; ${missing.length} not recorded`) : "";
  if (n === 1) return `${yes[0] ?? no[0]} ${yes.length ? verb : "did not meet"} ${the}${tail}`.replace("did not meet", better === "less" ? "went past" : "did not meet");
  if (!no.length) return `${n === 2 ? "Both" : `All ${n}`} ${verb} ${the}${tail}`;
  if (!yes.length) return `None of the ${n} ${verb} ${the}${tail}`;
  if (n > 5) return `${yes.length} of ${n} ${verb} ${the}${tail}`;
  return `${names(yes)} ${verb} ${the}; ${names(no)} did not${tail}`;
}

/** How far each bar runs: its share of its own plan (every plan is drawn to one length, so units may differ), on a scale
 *  that ends at the furthest one, at most twice the plan; past it a bar is cut and marked. */
export function barsOf(rows: readonly AgainstRow[]): { plan: number; actual: number | null; over: boolean }[] {
  const share = (r: AgainstRow) => (r.actual === null || r.plan === null || r.plan <= 0 ? null : Math.max(0, r.actual / r.plan));
  const reach = Math.min(2, Math.max(1, ...rows.map((r) => share(r) ?? 0)));
  return rows.map((r) => { const s = share(r); return { plan: r.plan !== null && r.plan > 0 ? 1 / reach : 0, actual: s === null ? null : Math.min(s, reach) / reach, over: s !== null && s > reach }; });
}
