// How Users & Permissions lays one account's access out: area by area, each
// a card holding what the person SEES there (the screens, lib/domain/tabs.ts)
// beside what they may CHANGE there (the permission keys,
// lib/domain/permissions.ts). The owner ticks each account on its own — there
// are no roles.
//
// Every screen sits in exactly one area and every key the page keeps sits in
// exactly one (tested), so a save — which stores the unticked screens as the
// hidden ones and the ticked keys as the account's — never drops one for
// want of a box. The notifications are in their own card (PERM_ALERTS).

import { ACCESS_PERM_KEYS, permDef } from "./permissions";
import { TABS, TRACKER_DELIVERED_TAB, TRACKER_LV_CLOSEOUT_TAB, TRACKER_LV_TAB, TRACKER_MATERIAL_TAB, TRACKER_CLOSEOUT_TAB } from "./tabs";

/** One box of a card: a screen's id or a key, under the short name the
 *  card's own title lets it carry. */
export interface AccessItem {
  id: string;
  label: string;
}

export interface AccessArea {
  id: string;
  title: string;
  /** One line under the title where the card needs it. */
  hint?: string;
  /** The screens of the area — ticked is shown. */
  see: AccessItem[];
  /** The keys of the area — ticked may change it. */
  edit: AccessItem[];
}

const s = (id: string, label: string): AccessItem => ({ id, label });

export const ACCESS_AREAS: AccessArea[] = [
  {
    id: "tracker-tr",
    title: "Plan Tracker — Transformers",
    see: [s("tracker", "Sheet (monthly & weekly)"), s(TRACKER_CLOSEOUT_TAB, "Closed column"), s(TRACKER_DELIVERED_TAB, "Delivered column"), s(TRACKER_MATERIAL_TAB, "🧱 Material")],
    edit: [
      s("tracker.status", "Close / reopen / hold"), s("tracker.qty", "Quantity & specs"), s("tracker.priority", "Priority ⭐"),
      s("tracker.components", "Components (N/A)"), s("tracker.push", "Send to worklist 📤"), s("tracker.prep", "Drawing & nesting — mark"), s("material.actual", "🧱 Material — enter"), s("material.remove", "🧱 Material — remove"),
      s("tracker.editAll", "Edit every column — both lines"),
    ],
  },
  {
    id: "tracker-lv",
    title: "Plan Tracker — LV Panels",
    see: [s(TRACKER_LV_TAB, "Sheet"), s(TRACKER_LV_CLOSEOUT_TAB, "Closed column")],
    edit: [s("lv.status", "Close / reopen / hold"), s("lv.qty", "Quantity"), s("lv.priority", "Priority ⭐"), s("lv.prep", "Drawing & nesting — mark")],
  },
  {
    id: "floor",
    title: "Floor",
    hint: "Every stage records on its own Floor page — Fabrication, Welding, Shot Blast, Painting and Delivered; the panels' Punching, Bending and Painting. The Plan Trackers only read.",
    see: [
      s("worklist.cut", "Fabrication"), s("worklist.welding", "Welding"), s("worklist.shotblast", "Shot Blast"), s("worklist.painting", "Painting"), s("worklist.delivered", "Delivered"),
      s("worklist.punching", "LV Punching"), s("worklist.bending", "LV Bending"), s("worklist.lv-painting", "LV Painting"), s("floor3d", "3D Floor"),
    ],
    edit: [s("cut.edit", "Fab — record"), s("welding.edit", "Welding — record"), s("tracker.shp", "Shot Blast — record"), s("painting.edit", "Painting — record"), s("tracker.delivered", "Delivered — record"), s("lv.punching", "LV Punch & Press — record"), s("lv.bending", "LV Bending — record"), s("lv.painting", "LV Painting — record")],
  },
  {
    id: "logs",
    title: "Daily log & Shifts",
    hint: "A Daily log row is edited with its department's record key.",
    see: [s("log", "Log — recorded papers & rows"), s("handover", "Daily log"), s("report.daily", "Daily production report"), s("report.production", "Production report"), s("shifts", "Shifts"), s("workers", "Production workers")],
    edit: [
      s("shifts.cut", "Shift log — Fabrication"), s("shifts.welding", "Shift log — Welding"), s("shifts.shotblast", "Shift log — Shot Blast"), s("shifts.painting", "Shift log — Painting"),
      s("shifts.lv", "Shift log — LV panels"), s("workers.manage", "Workers list"), s("reports.daily", "Daily production report — open"),
    ],
  },
  {
    id: "material",
    title: "Material",
    see: [s("material", "Material")],
    edit: [s("material.history", "History & earlier sheets")],
  },
  {
    id: "closeout",
    title: "Close-out",
    see: [s("closeout", "Closing")],
    edit: [s("closeout.edit", "Closing — Transformers"), s("lv.closeout", "Closing — LV panels")],
  },
  {
    id: "planning",
    title: "Planning",
    hint: "The cutting-plan app inside this one: the week's plan built, nested and accepted — then on the machines, ticked as it is cut (Fab — record).",
    see: [s("planning", "Planning"), s("cutplan", "Machine plan"), s("capacity", "Capacity")],
    edit: [s("planning.use", "Open Planning — build, nest and accept plans"), s("cutplan.import", "Machine plan — bring in & close"), s("capacity.manage", "Capacity — edit the setup & save simulations")],
  },
  {
    id: "admin",
    title: "Admin tools",
    see: [s("orders", "Orders Registry"), s("history", "Change history"), s("plant", "Plant setup")],
    edit: [s("plans.import", "Import plans — Transformers"), s("lv.import", "Import plans — LV panels"), s("plant.manage", "Plant setup — places, work centres, machines & crews")],
  },
];

/** Keys still in the catalogue that do nothing any more — left off the page,
 *  so a save drops them. */
export const RETIRED_PERM_KEYS: readonly string[] = [];

/** Every key the page keeps a box for: the access rights, less the retired
 *  ones. What "Admin" starts ticked with. */
export const AREA_PERM_KEYS: readonly string[] = ACCESS_PERM_KEYS.filter((k) => !RETIRED_PERM_KEYS.includes(k));

/** What no area holds yet — a screen or a key added to the catalogue and
 *  not placed in a card. The page shows it in a card of its own, so a save
 *  can never hide a screen or drop a key for want of a box; the test asks
 *  for it to be empty. Null when everything is placed. */
export function unplacedArea(areas: readonly AccessArea[] = ACCESS_AREAS): AccessArea | null {
  const seen = new Set(areas.flatMap((a) => a.see.map((i) => i.id)));
  const held = new Set(areas.flatMap((a) => a.edit.map((i) => i.id)));
  const see = TABS.filter((t) => !seen.has(t.id)).map((t) => s(t.id, t.label));
  const edit = AREA_PERM_KEYS.filter((k) => !held.has(k)).map((k) => s(k, permDef(k)?.label ?? k));
  return see.length + edit.length > 0 ? { id: "other", title: "Other", see, edit } : null;
}

/** A box's tooltip: the key's own description, or the screen's full name. */
export function accessItemHint(item: AccessItem, kind: "see" | "edit"): string {
  if (kind === "edit") return permDef(item.id)?.desc ?? "";
  return TABS.find((t) => t.id === item.id)?.label ?? "";
}

/** How many of an area's boxes are ticked, for its header. */
export function areaCount(area: AccessArea, perms: ReadonlySet<string>, hidden: ReadonlySet<string>): { see: number; edit: number } {
  return { see: area.see.filter((i) => !hidden.has(i.id)).length, edit: area.edit.filter((i) => perms.has(i.id)).length };
}

/** How many rights (the page's keys, not the notifications) an account holds. */
export function rightsHeld(perms: ReadonlySet<string>): number {
  return AREA_PERM_KEYS.filter((k) => perms.has(k)).length;
}
