// What an order makes, in the words a person says it by (#1441, Beda 29-12: the item's name, never its code). A transformer
// is known by its BoM; a meter box and a panel by the product their plan names, its short word written out. Pure.
import type { ProductLine } from "./lines";
import { LV_PANELS } from "./rules/routing";

const BOXES: readonly (readonly [RegExp, string])[] = [
  [/^CT\s*MB\b/i, "CT meter box"], [/^TRIP+LE\s*MB\b/i, "Triple meter box"], [/^MODULAR\s*MB\b/i, "Modular meter box"], [/^DMB\b/i, "Double meter box"], [/^SMB\b/i, "Single meter box"],
];

/** The item of an order: `code` is its BoM (its FG where the plan has none), what stands when the plan names no product. */
export function itemName(line: ProductLine, product: string | null | undefined, code: string): string {
  const p = (product ?? "").trim();
  if (line === "TR" || !p) return code;
  if (line === "LV") return LV_PANELS.some((x) => x === p.toUpperCase()) ? `${p.toUpperCase()} panel` : p;
  return BOXES.find(([re]) => re.test(p))?.[1] ?? p;
}
