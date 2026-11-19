// A page's colour, by what it is about — the same tones the popups wear
// (components/Modal.tsx): the table heads' rule, the bars' line and the
// section headings take it, so a page of material reads as material's.

export type PageTone = "brand" | "closeout" | "material" | "people" | "ai" | "settings";

/** Path prefixes and the tone of the pages under them — the first that matches wins. */
const TONES: readonly [prefix: string, tone: PageTone][] = [
  ["/dashboards/closeout", "closeout"],
  ["/closeout", "closeout"],
  ["/dashboards/material", "material"],
  ["/dashboards/consumables", "material"],
  ["/material", "material"],
  ["/consumables", "material"],
  ["/physical", "material"],
  ["/admin/ai", "ai"],
  ["/ai", "ai"],
  ["/automations", "ai"],
  ["/admin/users", "people"],
  ["/admin/workers", "people"],
  ["/shifts", "people"],
  ["/chat", "people"],
  ["/admin", "settings"],
  ["/calendar", "settings"],
];

/** The tone of the page at `pathname`: planning and production (brand) unless it is under a listed area. */
export function pageTone(pathname: string): PageTone {
  const path = pathname.split("?")[0];
  for (const [prefix, tone] of TONES) {
    if (path === prefix || path.startsWith(`${prefix}/`)) return tone;
  }
  return "brand";
}
