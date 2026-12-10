// Granular permission keys. The admin assigns any combination per account from
// the in-app Users page. Viewing is free for every active account — permissions
// gate WRITES, save the few screens a key opens (TAB_KEYS in lib/domain/tabs.ts:
// Planning). Admins follow their ticks like everyone else; isAdmin
// itself unlocks user management, settings and the admin pages with no key.
//
// Production is recorded with Read papers on the Plan Tracker (D210): the
// Floor pages, the Daily logs, the worklists and the trackers' own editing are
// gone, and with them their keys (a department's record key, the trackers'
// status / quantity / priority / push / edit-every-column keys, the panels'
// stage keys, the daily report's). An account that still holds one keeps it
// stored, harmlessly: parsePerms reads only the keys below. The panels line
// keeps keys of its own. The Users page lays the keys out area by area, each
// beside the screens it works on (lib/domain/accessAreas.ts). Who may use the
// AI assistant is kept on AI assistant settings (AiAccess), not here.

import { DEFAULT_LINE, type ProductLine } from "./lines";
import { parseHiddenTabs, serializeHiddenTabs } from "./tabs";
import { SHOT_BLAST } from "./terms";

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
      { key: "cut.edit", label: "Fabrication — tick the pieces cut", desc: "Tick the pieces cut on the Machine plan (day × machine × order × part)" },
      { key: "shifts.cut", label: "Shift log — Fabrication", desc: "On Shifts: type Fabrication's attendance of a day (present, absent, overtime) and record its machine downtime" },
      { key: "shifts.welding", label: "Shift log — Welding", desc: "On Shifts: type Welding's attendance of a day (present, absent, overtime) and record its downtime" },
      { key: "shifts.shotblast", label: `Shift log — ${SHOT_BLAST}`, desc: `On Shifts: type ${SHOT_BLAST}'s attendance of a day (present, absent, overtime) and record its downtime` },
      { key: "shifts.painting", label: "Shift log — Painting", desc: "On Shifts: type Painting's attendance of a day (present, absent, overtime) and record its downtime" },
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
      { key: "closeout.edit", label: "Closing — record", desc: "Type the ERP MO and move the status of the Closing page's transformer rows (Done once it is closed on the ERP), edit and delete them and keep their notes — kept by hand, nothing is read from the ERP" },
    ],
  },
  {
    name: "Plan Tracker",
    perms: [
      { key: "tracker.prep", label: "Drawing & nesting — mark", desc: "Mark a transformer BOM's drawing ready, or its drawing and nesting ready, with the day it was ready — from its mark on the Plan Tracker (every MO of the BOM shares it). Every mark is kept as the BOM's history; anyone signed in reads it on the Plan Tracker. The panels' BOMs have a key of their own" },
    ],
  },
  {
    // The panels line has its own keys — a transformer supervisor's permission
    // opens nothing on the panels, and the panel clerk's nothing on the tanks.
    name: "LV Panels",
    perms: [
      { key: "lv.closeout", label: "LV Closing — record", desc: "Type the ERP MO and move the status of the Closing page's LV panel rows, edit and delete them and keep their notes" },
      { key: "shifts.lv", label: "Shift log — LV panels & meter boxes", desc: "On Shifts: type the panels' and meter boxes' attendance of a day (one shared paper: laser, punching, bending, painting) and record their downtime" },
      { key: "lv.prep", label: "LV drawing & nesting — mark", desc: "Mark a panel BOM's drawing ready, or its drawing and nesting ready, with the day it was ready — from its mark on the LV Plan Tracker. Every mark is kept as the BOM's history; anyone signed in reads it on the LV Plan Tracker" },
      { key: "lv.plans", label: "LV plan — import", desc: "Bring in the LV panels' (USS / PSS) monthly plan orders on the LV Plan Tracker (Plan orders: the Sub-Station plan file or one order by hand), reviewed before Confirm" },
    ],
  },
  {
    // A line of its own since ADR 0026: its keys start with nobody (the owner holds every key).
    name: "Meter Boxes",
    perms: [
      { key: "mb.plans", label: "Meter box plan — import", desc: "Bring in the meter boxes' monthly plan orders on the MB Plan Tracker (Plan orders: the Meter Box plan file or one order by hand), reviewed before Confirm" },
      { key: "mb.closeout", label: "MB Closing — record", desc: "Type the ERP MO and move the status of the Closing page's meter box rows, edit and delete them and keep their notes" },
      { key: "mb.prep", label: "MB drawing & nesting — mark", desc: "Mark a meter box BOM's drawing ready, or its drawing and nesting ready, with the day it was ready — from its mark on the MB Plan Tracker" },
    ],
  },
  {
    // every line's papers: a line's rows only from whom sees that line's Plan Tracker (lib/server/paperRights.ts)
    name: "Recording",
    perms: [
      { key: "report.record", label: "Read papers — record, fix & void", desc: "Read papers on the Plan Tracker bar (the AI reads the photo or file, the rows are reviewed, Confirm records them) for the lines whose Plan Tracker the person sees, and fix, void or put back a recorded row on the Log. Also types any department's attendance on Shifts. The papers kept open to whom sees the Log or records them" },
    ],
  },
  {
    name: "Admin",
    perms: [
      { key: "plans.import", label: "Plans — import", desc: "Bring in the transformers' monthly plan orders on the Plan Tracker (Plan orders: a monthly file or one order by hand), and import the weekly plan on the Orders Registry's Weekly view" },
    ],
  },
];

const BASE_PERMISSIONS: PermDef[] = PERM_CATEGORIES.flatMap((c) => c.perms);

export const PERMISSIONS: PermDef[] = BASE_PERMISSIONS;

export const PERM_KEYS = new Set(PERMISSIONS.map((p) => p.key));

/** Gates nobody holds: hasPerm refuses them to everyone, admins included (an
 *  unknown key is otherwise an admin's). None now. */
export const SEALED_PERM_KEYS: ReadonlySet<string> = new Set<string>();

/** Every access right (no notifications, no opt-in choices) — what an admin
 *  starts ticked with, and what the owner holds without ticking. */
export const ACCESS_PERM_KEYS = PERMISSIONS.filter((p) => !p.notify && !p.optIn).map((p) => p.key);

/** Retired keys auto-expand to their granular successors, so accounts created
 *  before the split keep working without touching the database. */
const LEGACY: Record<string, string[]> = {
  // Fabrication's tracker column and its worklist were two keys: either one now holds the merged key
  "tracker.cut": ["cut.edit"],
};

/** The right to record papers: Read papers on the Plan Tracker, and the Log's fix / void / put back. */
export const RECORD_PERM = "report.record";

/** The right to MATERIAL's History — the uploads, what each changed and the
 *  earlier sheets to download. */
export const MATERIAL_HISTORY_PERM = "material.history";


/** The right to enter the material an order's part takes, from the 🧱 on the
 *  monthly Plan Tracker (lib/domain/moMaterial.ts). */
export const MATERIAL_ACTUAL_PERM = "material.actual";

/** The right to remove a material entry — apart from entering one. */
export const MATERIAL_REMOVE_PERM = "material.remove";

/** The line's key for the same job: importing plans, the Close-out log, a BOM's
 *  drawing & nesting mark — one key per product line (ADR 0026: TR, LV, MB). The
 *  panels' and meter boxes' plan keys are new (#243: lv.plans / mb.plans, held by
 *  nobody at first; the old app's lv.import stays retired, as some accounts still
 *  store it: nothing checks it, and parsePerms drops it). Every meter box key starts with nobody (ADR 0026). */
export function linePermKey(line: string, job: "import" | "closeout" | "prep"): string {
  if (line === "LV" || line === "MB") return `${line.toLowerCase()}.${job === "import" ? "plans" : job}`;
  return { import: "plans.import", closeout: "closeout.edit", prep: "tracker.prep" }[job];
}

/** The right to bring in a plan (Plan orders): the transformers' (TX), the LV panels' or the meter boxes'. */
export const planPermKey = (plan: "TX" | "LV" | "MB"): string => linePermKey(plan === "TX" ? "TR" : plan, "import");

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
    // a key of a screen gone is dropped (it switches nothing); a merged one becomes its successor
    for (const expanded of LEGACY[key] ?? []) if (PERM_KEYS.has(expanded)) out.add(expanded);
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
const keysOf = (category: string) => new Set(PERM_CATEGORIES.filter((c) => c.name === category).flatMap((c) => c.perms.map((p) => p.key)));
const LV_KEYS = keysOf("LV Panels"), MB_KEYS = keysOf("Meter Boxes");
const TR_KEYS = new Set([
  ...PERM_CATEGORIES.filter((c) => c.name === "Departments" || c.name === "Plan Tracker").flatMap((c) => c.perms.map((p) => p.key)),
  ...(["import", "closeout"] as const).map((job) => linePermKey("TR", job)),
]);

/** The line a screen opens on for this person when its address names none:
 *  the panels for someone who records on the panels (and maybe the boxes) but
 *  not the transformers, the meter boxes for someone who records only on the
 *  boxes, the transformers for everyone else — admins included. Only where a
 *  screen OPENS; what the person may see or change is untouched. */
export function defaultLineOf(perms: Iterable<string>, isAdmin: boolean): ProductLine {
  if (isAdmin) return DEFAULT_LINE;
  let lv = false, mb = false;
  for (const k of perms) {
    if (TR_KEYS.has(k)) return DEFAULT_LINE;
    if (LV_KEYS.has(k)) lv = true;
    if (MB_KEYS.has(k)) mb = true;
  }
  return lv ? "LV" : mb ? "MB" : DEFAULT_LINE;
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
