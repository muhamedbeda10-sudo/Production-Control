// Granular permission keys. The admin assigns any combination per account from
// the in-app Users page. Viewing is free for every active account — permissions
// gate WRITES, save the few screens a key opens (TAB_KEYS in lib/domain/tabs.ts:
// Planning, the daily production report). Admins follow their ticks like everyone else; isAdmin
// itself unlocks user management, settings and the admin pages with no key.
//
// One key records a department everywhere: where its production is recorded
// — the line's first stage on the Plan Tracker (Fab; the panels' Punch),
// Fabrication on its Floor page as well, every stage after it on its Floor
// page, the panels' Bending on both — and its rows in the Daily Logs
// (they were two keys once; an account that held either holds the merged
// one — LEGACY below). The panels
// line keeps keys of its own. The Users page lays the keys out area by area,
// each beside the screens it works on (lib/domain/accessAreas.ts). Who may
// use the AI assistant is kept on AI assistant settings (AiAccess), not here.

import { isLvStep, lvPermKey } from "./lv";
import { isLvItem } from "./meterBox";
import { DEFAULT_LINE, type ProductLine } from "./lines";
import { parseHiddenTabs, serializeHiddenTabs } from "./tabs";

export interface PermDef {
  key: string;
  label: string;
  desc: string;
  /** A notification, not an access right: never ticked in bulk (an admin
   *  gets the access rights, not everyone's alerts). */
  notify?: true;
  /** A choice the person opts into, not an access right: never ticked in
   *  bulk, and not handed to the owner with the rights either — the owner
   *  ticks it for themselves like anyone else. */
  optIn?: true;
}

export interface PermCategory {
  name: string;
  perms: PermDef[];
}

export const PERM_CATEGORIES: PermCategory[] = [
  {
    name: "Departments",
    perms: [
      { key: "cut.edit", label: "Fabrication — record", desc: "Type the Fab column on the Plan Tracker — an MO's cell, or a BOM's merged row spread over its MOs (the weekly plan first) — and edit Fabrication rows in the Daily Logs — and tick the pieces cut on the Machine plan" },
      { key: "welding.edit", label: "Welding — record", desc: "Record on Floor → Welding what Fabrication handed over — an MO's line, or a BOM's merged line spread over its MOs (the weekly plan first) — and edit Welding rows in the Daily Logs. The Weld column on the Plan Tracker only reads" },
      { key: "tracker.shp", label: "Shot blast — record", desc: "Record on Floor → Shot Blast what Welding handed over — an MO's line, or a BOM's merged line spread over its MOs (the weekly plan first) — and edit Shot Blast rows in the Daily Logs (every component — the core's last stage, the others' before painting). The SHB column on the Plan Tracker only reads" },
      { key: "painting.edit", label: "Painting — record", desc: "Record on Floor → Painting what Shot Blast handed over — an MO's line, or a BOM's merged line spread over its MOs (the weekly plan first) — and edit Painting rows in the Daily Logs. The Paint column on the Plan Tracker only reads" },
      { key: "shifts.cut", label: "Shift log — Fabrication", desc: "Record who worked in Fabrication each day, their shift and overtime, the machine they were on, and machine downtime" },
      { key: "shifts.welding", label: "Shift log — Welding", desc: "Record who worked in Welding each day, their shift and overtime" },
      { key: "shifts.shotblast", label: "Shift log — Shot Blast", desc: "Record who worked on the shot-blast cabinets each day, their shift and overtime, and downtime" },
      { key: "shifts.painting", label: "Shift log — Painting", desc: "Record who worked on the paint lines each day, their shift and overtime, and downtime" },
    ],
  },
  {
    name: "Workers",
    perms: [
      { key: "workers.manage", label: "Workers list — manage", desc: "Add, edit and deactivate the shop-floor workers who appear on the shift log" },
    ],
  },
  {
    name: "Planning",
    perms: [
      { key: "planning.use", label: "Planning — open the planning app", desc: "Open Planning (/planning/): upload the week's plan, build it, generate the nesting, compare the methods and accept a plan, and the plan library. Signed in with this app's own account" },
      { key: "capacity.manage", label: "Capacity — edit the setup & save simulations", desc: "On Capacity: change the machines' shifts, hours, overtime and availability, the labour pools' man-hours, the items' daily targets and their route steps (times, rates, crew, confidence, source), and save or delete a simulation. Looking at Capacity is its tab" },
      { key: "cutplan.import", label: "Machine plan — bring in & close", desc: "On the Machine plan: bring a plan accepted in Planning onto the machines (or again while nothing is cut on it), and send its actual cuts back to Planning — which closes it; the rest stays backlog for the next plan. Recording the pieces cut is Fabrication's own key" },
    ],
  },
  {
    name: "Reports",
    perms: [
      { key: "reports.daily", label: "Daily production report — open", desc: "Open the management's daily production report (Daily log → Report): every order of both lines, planned vs made, transferred to FG, remaining, status, and its Excel download" },
    ],
  },
  {
    name: "Plant",
    perms: [
      { key: "plant.manage", label: "Plant setup — manage", desc: "Add, edit and deactivate the plant's places, work centres and machines (with the plan code, the thicknesses and the lines each works for), and set who works each machine as a rule — Admin → Plant setup" },
    ],
  },
  {
    name: "Material",
    perms: [
      { key: "material.actual", label: "Material — actual", desc: "The 🧱 on the monthly Plan Tracker (an MO's, or a BOM's for all its MOs): enter the sheets and bars one unit actually takes (adding a material not on the BOM), against the BOM kept for the order — for one MO, part of it, or a whole BOM spread over its MOs in the plan's order. Removing an entry is Material — remove an entry. Never writes to the Daily log" },
      { key: "material.remove", label: "Material — remove an entry", desc: "Remove a mistaken material entry — the bin on the MATERIAL tab and the ✕ in the 🧱 window. The entry is kept, marked removed with who removed it, and stops counting. A key of its own: Material — actual enters but does not remove" },
      { key: "material.history", label: "Material — history & earlier sheets", desc: "The old nesting sheet's history: every sheet uploaded with who uploaded it and when, and what each upload changed line by line (a figure before → after, a line added or removed). No screen shows it any more; the assistant reads it only for someone who holds this" },
    ],
  },
  {
    name: "Close-out",
    perms: [
      { key: "closeout.edit", label: "Closing — record", desc: "Type the ERP MO and move the status of the Closing page's transformer rows (Done once it is closed on the ERP — the row then moves to the Daily log, where this key opens it again), edit and delete them and keep their notes; and type a transformer order's Closed (Odoo) quantities in the Plan Tracker's Edit order — kept by hand, nothing is read from the ERP" },
    ],
  },
  {
    name: "Plan Tracker",
    perms: [
      { key: "tracker.status", label: "Close / reopen / hold orders", desc: "Close finished orders (they leave the daily screens), reopen them, and put orders on hold or release them" },
      { key: "tracker.components", label: "Required components (N/A)", desc: "Mark which components an order does not need, in the Plan Tracker's Edit order — they leave the worklists and stop gating completion" },
      { key: "tracker.qty", label: "Order quantity — edit", desc: "Change a transformer order's Required quantity (e.g. apply a confirmed decrease from a monthly revision) and its specs (Fins, Colour, CRC, SFM) in the Plan Tracker's Edit order. The panels' orders have a key of their own" },
      { key: "tracker.priority", label: "Priority flag ⭐", desc: "Flag transformer orders as priority — they show in the dedicated table on top of every dept worklist. The panels' orders have a key of their own" },
      { key: "tracker.delivered", label: "Delivered — record", desc: "Type the transformers' Delivered column on the Plan Tracker — an MO's cell, or a BOM's merged row spread over its MOs (an admin corrects its rows on the Daily log)" },
      { key: "tracker.editAll", label: "Plan Tracker — edit every column", desc: "Type any stage cell on the Plan Tracker, both lines — the transformers' Fab, Weld, SHB, Paint and Delivered (an MO's cell or a BOM's merged row) and the panels' Punch, Press, Bend, Paint and Delivered (an order's or a part's cell). The new total's difference is recorded today in the Daily log, through the same chain checks as the Floor pages. A key of its own: a department's key records on its Floor page only" },
      { key: "tracker.push", label: "Send to worklist 📤", desc: "Send an order down to a dept worklist with a chosen quantity per item" },
      { key: "tracker.prep", label: "Drawing & nesting — mark", desc: "Mark a transformer BOM's drawing ready, or its drawing and nesting ready, with the day it was ready — from its mark on the Plan Tracker (every MO of the BOM shares it). Every mark is kept as the BOM's history; anyone signed in reads it, on the Plan Tracker and on Floor → Fabrication. The panels' BOMs have a key of their own" },
    ],
  },
  {
    // The panels line has its own keys — a transformer supervisor's permission
    // opens nothing on the panels, and the panel clerk's nothing on the tanks.
    name: "LV Panels",
    perms: [
      { key: "lv.punching", label: "LV Punching — record", desc: "Record on Floor → LV Punching the order's punching — and a pressed part's press — and edit Punching rows in the Daily Logs. The LV Plan Tracker only reads" },
      { key: "lv.bending", label: "LV Bending — record", desc: "Record on Floor → LV Bending what punching handed over, and edit Bending rows in the Daily Logs. The LV Plan Tracker only reads" },
      { key: "lv.painting", label: "LV Painting — record", desc: "Record on Floor → LV Painting what bending handed over, and edit the panels' Painting rows in the Daily Logs. The LV Plan Tracker only reads" },
      { key: "lv.closeout", label: "LV Closing — record", desc: "Type the ERP MO and move the status of the Closing page's LV panel rows (a Done row moves to the Daily log, where this key opens it again), edit and delete them and keep their notes; and type a panel order's Closed (Odoo) quantity in the Plan Tracker's Edit order" },
      { key: "shifts.lv", label: "Shift log — LV panels", desc: "Record who worked on the panels each day (laser, punching, bending, painting), their shift and overtime" },
      { key: "lv.status", label: "LV orders — close / reopen / hold", desc: "Close finished panel orders, reopen them, and put panel orders on hold or release them" },
      { key: "lv.qty", label: "LV order quantity — edit", desc: "Change a panel order's Required quantity in the LV Plan Tracker's Edit order (e.g. apply a confirmed decrease from a monthly revision)" },
      { key: "lv.priority", label: "LV priority flag ⭐", desc: "Flag panel orders as priority, from the order's menu on the LV Plan Tracker — they come first on the panels' Floor pages" },
      { key: "lv.prep", label: "LV drawing & nesting — mark", desc: "Mark a panel BOM's drawing ready, or its drawing and nesting ready, with the day it was ready — from its mark on the LV Plan Tracker. Every mark is kept as the BOM's history; anyone signed in reads it, on the LV Plan Tracker and on Floor → LV Punching" },
      { key: "lv.import", label: "LV plans — import", desc: "Import the panels' monthly plan (the Orders Registry on LV Panels)" },
    ],
  },
  {
    name: "Admin",
    perms: [
      { key: "plans.import", label: "Plans — import", desc: "Import monthly plans (Orders Registry) and weekly plans" },
    ],
  },
];

const BASE_PERMISSIONS: PermDef[] = PERM_CATEGORIES.flatMap((c) => c.perms);

export const PERMISSIONS: PermDef[] = BASE_PERMISSIONS;

export const PERM_KEYS = new Set(PERMISSIONS.map((p) => p.key));

/** The key that types every stage cell on the Plan Tracker, both lines. */
export const TRACKER_EDIT_ALL = "tracker.editAll";

/** The key that records a transformer's Delivered. */
const TR_DELIVERED_PERM = "tracker.delivered";
/** Gates nobody holds: hasPerm refuses them to everyone, admins included (an
 *  unknown key is otherwise an admin's). None now. */
export const SEALED_PERM_KEYS: ReadonlySet<string> = new Set<string>();

/** Every access right (no notifications, no opt-in choices) — what an admin
 *  starts ticked with, and what the owner holds without ticking. */
export const ACCESS_PERM_KEYS = PERMISSIONS.filter((p) => !p.notify && !p.optIn).map((p) => p.key);

/** Retired keys auto-expand to their granular successors, so accounts created
 *  before the split keep working without touching the database. */
const LEGACY: Record<string, string[]> = {
  // "Plan Tracker — edit" used to cover status + components + qty
  "tracker.edit": ["tracker.status", "tracker.components", "tracker.qty"],
  // a department's tracker column and its worklist were two keys: either
  // one now holds the merged key
  "tracker.cut": ["cut.edit"],
  "tracker.weld": ["welding.edit"],
  "tracker.paint": ["painting.edit"],
  "lv.tracker.punch": ["lv.punching"],
  "lv.tracker.bend": ["lv.bending"],
  "lv.tracker.paint": ["lv.painting"],
};

/** Worklist/handover dept -> the permission key that allows writing to it.
 *  A transformer's "Delivered" is tracker.delivered; Shot Blast keeps the key
 *  it was born with (tracker.shp) for its worklist too. */
export function deptPermKey(dept: string): string {
  if (dept === "Delivered") return TR_DELIVERED_PERM;
  if (dept === "ShotBlast") return "tracker.shp";
  // punching and bending exist only on the panels line — their own keys
  if (dept === "Punching" || dept === "Bending") return `lv.${dept.toLowerCase()}`;
  return `${dept.toLowerCase()}.edit`;
}

/** The key that edits one ledger row: a panel's row (item PNL) — and a meter
 *  box part's — follows the LV keys whatever its department; a transformer's
 *  the department's. The panel's TYPE (USS / LSS) sits on its order, never
 *  on a ledger row. */
export function ledgerPermKey(dept: string, item: string): string {
  if (isLvItem(item)) {
    // the press is punching's second step, under punching's key
    if (isLvStep(dept)) return lvPermKey(dept);
    return `lv.${dept.toLowerCase()}`;
  }
  return deptPermKey(dept);
}

/** The right to MATERIAL's History — the uploads, what each changed and the
 *  earlier sheets to download. */
export const MATERIAL_HISTORY_PERM = "material.history";


/** The right to enter the material an order's part takes, from the 🧱 on the
 *  monthly Plan Tracker (lib/domain/moMaterial.ts). */
export const MATERIAL_ACTUAL_PERM = "material.actual";

/** The right to remove a material entry — apart from entering one. */
export const MATERIAL_REMOVE_PERM = "material.remove";

/** The line's key for the same job: closing and holding orders, an order's
 *  quantity, its priority flag, importing plans, the Close-out log, a BOM's
 *  drawing & nesting mark — one key per
 *  product line. */
export function linePermKey(line: string, job: "status" | "qty" | "priority" | "import" | "closeout" | "prep"): string {
  if (line === "LV") return `lv.${job}`;
  return { status: "tracker.status", qty: "tracker.qty", priority: "tracker.priority", import: "plans.import", closeout: "closeout.edit", prep: "tracker.prep" }[job];
}

/** The keys that may settle an order's quantity (a figure a plan import held
 *  back): its line's qty key or its line's import key — either is enough. */
export function qtyDecisionKeys(line: string): string[] {
  return [linePermKey(line, "qty"), linePermKey(line, "import")];
}

/** A transformer stage -> the key that records it: the department's own
 *  (Cut → cut.edit, Welding → welding.edit, Painting → painting.edit,
 *  ShotBlast → tracker.shp) — it types that column on the Plan Tracker.
 *  Delivered is tracker.delivered. */
export function trackerPermKey(dept: string): string {
  const map: Record<string, string> = { Cut: "cut.edit", Welding: "welding.edit", Painting: "painting.edit", ShotBlast: "tracker.shp", Delivered: TR_DELIVERED_PERM };
  return map[dept] ?? `tracker.${dept.toLowerCase()}`;
}

/** Shift-log department -> its permission key (Cut → shifts.cut, ShotBlast →
 *  shifts.shotblast …). */
export function shiftPermKey(dept: string): string {
  if (dept === "Punching" || dept === "Bending" || dept === "PaintingLV") return "shifts.lv";
  return `shifts.${dept.toLowerCase()}`;
}

export function parsePerms(csv: string): Set<string> {
  const out = new Set<string>();
  for (const raw of csv.split(",")) {
    const key = raw.trim();
    if (PERM_KEYS.has(key)) out.add(key);
    for (const expanded of LEGACY[key] ?? []) out.add(expanded);
  }
  return out;
}

export function serializePerms(perms: Iterable<string>): string {
  return [...new Set([...perms].filter((p) => PERM_KEYS.has(p)))].join(",");
}

/** Notifications, not rights — a person's own, apart from the access areas
 *  (lib/domain/accessAreas.ts). */
export const PERM_ALERTS: readonly string[] = [];

export function permDef(key: string): PermDef | undefined {
  return PERMISSIONS.find((p) => p.key === key);
}

// The keys that make someone a worker of one line: the LV Panels group's
// for the panels; the departments', the Plan Tracker's and the transformer
// side of every per-line job for the transformers.
const LV_KEYS = new Set(PERM_CATEGORIES.filter((c) => c.name === "LV Panels").flatMap((c) => c.perms.map((p) => p.key)));
const TR_KEYS = new Set([
  ...PERM_CATEGORIES.filter((c) => c.name === "Departments" || c.name === "Plan Tracker").flatMap((c) => c.perms.map((p) => p.key)),
  ...(["status", "import", "closeout"] as const).map((job) => linePermKey("TR", job)),
]);

/** The line a screen opens on for this person when its address names none:
 *  the panels for someone who records only on the panels, the transformers
 *  for everyone else — admins included. Only where a screen OPENS; what the
 *  person may see or change is untouched. */
export function defaultLineOf(perms: Iterable<string>, isAdmin: boolean): ProductLine {
  if (isAdmin) return DEFAULT_LINE;
  let lv = false;
  for (const k of perms) {
    if (TR_KEYS.has(k)) return DEFAULT_LINE;
    if (LV_KEYS.has(k)) lv = true;
  }
  return lv ? "LV" : DEFAULT_LINE;
}

/** A short fingerprint of what shapes an account's menus — its standing, its
 *  keys and its hidden screens. An open page compares it with the server's
 *  now and then (components/AccessRefresh.tsx) and redraws its bar when the
 *  owner changed the account's access, with no reload by hand. */
export function accessStamp(u: { isAdmin: boolean; isOwner: boolean; perms: string; hiddenTabs: string }): string {
  const text = `${u.isOwner ? 1 : 0}${u.isAdmin ? 1 : 0}|${[...parsePerms(u.perms)].sort().join(",")}|${serializeHiddenTabs(parseHiddenTabs(u.hiddenTabs))}`;
  // FNV-1a, 32 bits: a fingerprint, not a secret
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}
