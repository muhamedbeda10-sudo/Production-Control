import { formatFigure } from "./format";

/** What the dashed line over a row of days is (#1441): one target, or each day's own where it changed, the last day's said.
 *  "" = the last day is held to none. */
export function targetSaid(targets: readonly (number | null | undefined)[]): string {
  const now = targets.at(-1);
  if (!now) return "";
  return `${new Set(targets.filter(Boolean)).size < 2 ? "target" : "the day's target, now"} ${formatFigure(now)}`;
}
