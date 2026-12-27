// What left the plant and when, in component units: the MTR sheet as every count reads it (`mtrCounted`, ADR 0108), a line a
// day x project x model x component. Read by the weekly sheet's learned delay (lib/tracking/weekReality.ts, ADR 0144).
import type { MtrLine, TrackSettings } from "./inputs/tables";
import { mtrCounted, mtrItemsOf, msnBom } from "./mtr";
import { isNum, lc, str, trimS } from "./values";

/** Units of a component that left on a day (serial): the project (SOI) and the model as written, lower case ('' = the
 *  MSN names none of the project's models). */
export interface MtrOut { day: number; soi: string; bom: string; component: string; qty: number }

/** `soiBoms` = each project's models (lower case both): what an MSN is read against (RULE 3). */
export function mtrOutOf(lines: readonly MtrLine[], items: TrackSettings["mtrItems"], soiBoms: Record<string, string[]>): MtrOut[] {
  return mtrCounted(lines, mtrItemsOf(items), soiBoms).lines.flatMap(({ m, part }) => {
    if (part === undefined || !isNum(m.date) || !isNum(m.qty) || m.qty <= 0) return [];
    const soi = lc(trimS(m.soi));
    return [{ day: Math.floor(m.date), soi, bom: msnBom(m.msn, soiBoms[soi]).bom, component: str(part), qty: m.qty }];
  });
}
