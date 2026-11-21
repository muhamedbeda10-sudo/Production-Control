// The close-out log's products: a typed product folded onto its series. Pure.

import { CLOSEOUT_PRODUCTS } from "./closeout";

/** A series is a product name. The sheet's six come first, in the fixed order
 *  the charts colour them; any other product logged is its own series after
 *  them, under the name it was typed — a new item closed on the ERP shows up by
 *  name, not as "Other". "Other" is only a row with no product at all. */
export type CloseoutSeries = string;
export const OTHER_SERIES = "Other";

/** Fold a typed product onto its series — the sheet's names however cased or
 *  abbreviated, anything else tidied to Title Case so "radiator", "Radiator "
 *  and "RADIATOR" are one series. */
export function productSeries(product: string | null | undefined): CloseoutSeries {
  const clean = (product ?? "").replace(/\s+/g, " ").trim();
  const key = clean.toLowerCase();
  if (!key) return OTHER_SERIES;
  for (const p of CLOSEOUT_PRODUCTS) if (p.toLowerCase() === key) return p;
  if (key === "enclosure" || key === "enclouser") return "Encloser";
  if (key === "cb" || key === "cable-box") return "Cable Box";
  if (key === "tc" || key === "top-cover") return "Top Cover";
  if (key === "cf" || key === "core-frame") return "Core Frame";
  if (key === "tn") return "Tank";
  // the arrester bracket is one product however the row names it: the
  // painting closing writes "Arrester", the office sheet "Arrester Bracket"
  if (key === "ar" || /^arrest[eo]r(\s*-?\s*bracket)?$/.test(key)) return "Arrester Bracket";
  return clean.split(" ").map((w) => (w.length > 3 && w === w.toUpperCase() ? w[0] + w.slice(1).toLowerCase() : w[0].toUpperCase() + w.slice(1))).join(" ");
}
