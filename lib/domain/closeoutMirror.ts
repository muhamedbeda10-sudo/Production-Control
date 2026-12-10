import { ITEM_PART, type Item } from "@/lib/domain/constants";
import { productSeries } from "@/lib/domain/closeoutStats";

/** The rows born of a closing — the rest were typed or imported. "plan": added on the Closing page from what the Plan
 *  Tracker shows finished (since 10-12, lib/tracking/closingFeed.ts). */
export const BORN_SOURCES: readonly string[] = ["painting", "shotblast", "delivered", "plan"];

/** The default status a born row starts in — the clerk's "still to close". */
export const MIRROR_STATUS = "MO to be close";

/** The FG-CODE for a born row: the prior row's when one exists and is of
 *  the closing's BOM (a SOI can hold several BOMs of a part, and the ERP
 *  row is linked by its own BOM first), else `<part>-<BOM>` marked as a
 *  guess, else nothing (a part without a code). */
export function mirrorFgCode(prior: string | null | undefined, item: Item, bom: string): { fgCode: string; guessed: boolean } {
  const p = (prior ?? "").trim().toUpperCase();
  const b = bom.trim().toUpperCase();
  const priorBom = /^[A-Z]+-\d+-(.+)$/.exec(p)?.[1] ?? "";
  if (p && (!b || !priorBom || priorBom === b)) return { fgCode: p, guessed: false };
  const part = ITEM_PART[item].partCode;
  if (!part || !b) return { fgCode: p || "", guessed: !p };
  return { fgCode: `${part}-${b}`, guessed: true };
}

/** Two product names are the same product when they fold to the same series
 *  ("TC", "top cover" and "Top Cover" are all the top cover). */
export function sameProduct(a: string, b: string): boolean {
  return productSeries(a) === productSeries(b);
}
