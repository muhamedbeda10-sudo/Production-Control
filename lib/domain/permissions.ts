// Granular permission keys. The admin assigns any combination per account from
// the in-app Users page. Viewing is free for every active account — permissions
// gate WRITES only. Admins follow their ticks like everyone else; isAdmin
// itself unlocks user management, settings and the admin pages with no key.
//
// One key records a department everywhere: where its production is recorded
// — the line's first stage on the Plan Tracker (Fab; the panels' Punch),
// Fabrication on its Floor page as well, every stage after it on its Floor
// page, the panels' Bending on both — and its rows in the Daily Logs
// (they were two keys once; an account that held either holds the merged
// one — LEGACY below). The panels
// line keeps keys of its own. The Users page lays the keys out area by area,
// each beside the screens it works on (lib/domain/accessAreas.ts); the
// assistant's keys are kept on AI assistant settings alone (AI_PERM_KEYS),
// and the two pages never write each other's keys.

import { DEPTS } from "./constants";
import { LV_ITEM, isLvStep, lvPermKey, lvStageAt } from "./lv";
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
  /** Keeps the assistant off one of the person's own rights (AI_BLOCK_PREFIX
   *  + that right's key): a restriction, not an access right — never ticked
   *  in bulk, never handed to the owner with the rights. */
  aiBlock?: true;
}

export interface PermCategory {
  name: string;
  perms: PermDef[];
}

export const PERM_CATEGORIES: PermCategory[] = [
  {
    name: "Departments",
    perms: [
      { key: "cut.edit", label: "Fabrication — record", desc: "Type the Fab column on the Plan Tracker — an MO's cell, or a BOM's merged row spread over its MOs (the weekly plan first) — and edit Fabrication rows in the Daily Logs" },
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
      { key: "workers.manage", label: "Workers list — manage", desc: "Add, edit and deactivate the shop-floor workers who appear on the shift log and the consumables hand-outs" },
    ],
  },
  {
    name: "Material",
    perms: [
      { key: "stock.edit", label: "Physical material — count & import", desc: "Import the store's stock sheet on Material → Physical Material, correct a code's physical count or system figure, add and remove items, and note why a count differs" },
      { key: "material.actual", label: "Material — actual", desc: "The 🧱 on the monthly Plan Tracker (an MO's, or a BOM's for all its MOs): enter the sheets and bars one unit actually takes (adding a material not on the BOM), against the BOM kept for the order — for one MO, part of it, or a whole BOM spread over its MOs in the plan's order. Removing an entry is Material — remove an entry. Never writes to the Daily log" },
      { key: "material.remove", label: "Material — remove an entry", desc: "Remove a mistaken material entry — the bin on the MATERIAL tab, the ✕ in the 🧱 window, and the assistant's remove and undo. The entry is kept, marked removed with who removed it, and stops counting. A key of its own: Material — actual enters but does not remove" },
      { key: "material.history", label: "Material — history & earlier sheets", desc: "The old nesting sheet's history: every sheet uploaded with who uploaded it and when, what each upload changed line by line (a figure before → after, a line added or removed), and the earlier sheets as they were uploaded. The MATERIAL tab no longer shows the old sheet; the assistant reads its history only for someone who holds this" },
    ],
  },
  {
    name: "Close-out",
    perms: [
      { key: "closeout.edit", label: "Close-out log — record", desc: "Type the ERP MO and move the status of the Close-out log's transformer rows (Done once it is closed on the ERP), edit and delete them and keep their notes — the log is kept by hand, nothing is read from the ERP" },
    ],
  },
  {
    name: "Consumables",
    perms: [
      { key: "consumables.edit", label: "Consumables — manage limits", desc: "Set an item's limits on Material → Consumables (the pencil on its row) — every change is recorded — and record powder scrap" },
    ],
  },
  {
    name: "Plan Tracker",
    perms: [
      { key: "tracker.status", label: "Close / reopen / hold orders", desc: "Close finished orders (they leave the daily screens), reopen them, and put orders on hold or release them" },
      { key: "tracker.components", label: "Required components (N/A)", desc: "Mark which components an order does not need — they leave the worklists and stop gating completion" },
      { key: "tracker.qty", label: "Order quantity — edit", desc: "Change a transformer order's Required quantity manually (e.g. apply a confirmed decrease from a monthly revision), and type its spec columns (Fins, Colour, CRC, SFM). The panels' orders have a key of their own" },
      { key: "tracker.priority", label: "Priority flag ⭐", desc: "Flag transformer orders as priority — they show in the dedicated table on top of every dept worklist. The panels' orders have a key of their own" },
      { key: "tracker.delivered", label: "Delivered — record", desc: "Type the transformers' Delivered column on the Plan Tracker — an MO's cell, or a BOM's merged row spread over its MOs (an admin corrects its rows on the Daily log)" },
      { key: "tracker.push", label: "Send to worklist 📤", desc: "Send an order down to a dept worklist with a chosen quantity per item" },
    ],
  },
  {
    // The panels line has its own keys — a transformer supervisor's permission
    // opens nothing on the panels, and the panel clerk's nothing on the tanks.
    name: "LV Panels",
    perms: [
      { key: "lv.punching", label: "LV Punching — record", desc: "Type the Punch column on the LV Plan Tracker — a pressed part's Press with it — and edit Punching rows in the Daily Logs" },
      { key: "lv.bending", label: "LV Bending — record", desc: "Record what punching handed over — on Floor → LV Bending or in the Bend column of the LV Plan Tracker, the one total — and edit Bending rows in the Daily Logs" },
      { key: "lv.painting", label: "LV Painting — record", desc: "Record on Floor → LV Painting what bending handed over, and edit the panels' Painting rows in the Daily Logs. The Paint column on the LV Plan Tracker only reads" },
      { key: "lv.tracker.delivered", label: "LV Delivered — record", desc: "Type the Delivered column on the LV Plan Tracker (an admin corrects its rows on the Daily log)" },
      { key: "lv.closeout", label: "LV Close-out log — record", desc: "Type the ERP MO and move the status of the Close-out log's LV panel rows, edit and delete them and keep their notes" },
      { key: "shifts.lv", label: "Shift log — LV panels", desc: "Record who worked on the panels each day (laser, punching, bending, painting), their shift and overtime" },
      { key: "lv.status", label: "LV orders — close / reopen / hold", desc: "Close finished panel orders, reopen them, and put panel orders on hold or release them" },
      { key: "lv.qty", label: "LV order quantity — edit", desc: "Change a panel order's Required quantity manually, from the order's menu on the LV Plan Tracker (e.g. apply a confirmed decrease from a monthly revision)" },
      { key: "lv.priority", label: "LV priority flag ⭐", desc: "Flag panel orders as priority, from the order's menu on the LV Plan Tracker — they come first on the panels' Floor pages" },
      { key: "lv.import", label: "LV plans — import", desc: "Import the panels' monthly plan (the Orders Registry on LV Panels)" },
    ],
  },
  {
    name: "Admin",
    perms: [
      { key: "plans.import", label: "Plans — import", desc: "Import monthly plans (Orders Registry) and weekly plans" },
      { key: "calendar.manage", label: "Calendar — manage", desc: "Add and remove factory holidays" },
      { key: "machines.manage", label: "Machines — manage", desc: "Add, edit and retire the machines and lines of each department (the shift log and the worklists read the list), and keep each machine's rules — which work it takes, never takes or is preferred for — that ⚡ Plan follows" },
      { key: "simulator.edit", label: "What-ifs — save and delete scenarios", desc: "Through the assistant, save what-if scenarios under a name for everyone, overwrite them and delete them. Applying a scenario as the run order stays the admin's" },
      { key: "tasks.assign", label: "Tasks — give tasks", desc: "Give colleagues tasks through the assistant (or an automation), follow their updates and photos on the inbox's Tasks tab, approve what they mark done or return it for rework. Everyone can receive tasks and report on them" },
    ],
  },
  {
    // What the assistant may DO for this person. It never does more than the
    // person may do themselves: every change also needs the person's own key
    // for it (a tracker column, a worklist, the shift log …), and waits for
    // their approval in the chat unless it is a small one and they opted in.
    name: "AI assistant",
    perms: [
      { key: "ai.act.tracker", label: "AI — Plan Tracker, Daily log and worklists", desc: "The assistant may prepare changes on the Plan Tracker, the Daily log and the worklists for this person: close, reopen, hold and flag orders, quantities, specs and components, delivered totals, output taken off a production sheet or a photo of one, log corrections, the worklists' notes, returns, dates and hidden lines, and an admin's edits on the Orders Registry. Each one still needs the person's own permission for it" },
      { key: "ai.act.machines", label: "AI — machines and the distribution", desc: "The assistant may put lines and jobs on machines, order and split the queues, plan the machines, keep the machines' rules, and type in jobs (the fabrication board's sheet jobs with their parts) and record their sheets and pieces — within the person's own worklist and machines permissions" },
      { key: "ai.act.simulator", label: "AI — the simulator", desc: "The assistant may build and run what-if scenarios, save and delete them, and — for an admin — apply one as the run order" },
      { key: "ai.act.data", label: "AI — other data", desc: "The assistant may change the rest of the app's data for this person — the Close-out log, Physical material, Consumables (the catalogue and its limits, powder scrap), the shift roster, the calendar, workers and machines — each within the person's own permission for it" },
      { key: "ai.act.material", label: "AI — Material (🧱)", desc: "The assistant may enter material on the orders for this person — the units made and each material's actual per unit, on the MOs they name (the rest left out), filled like the 🧱 window — and remove an entry. Each still needs the person's own \"Material — actual\" key, and every entry is undoable from its card" },
      { key: "ai.act.setup", label: "AI — standard times and settings", desc: "The assistant may change the plant's set-up for this person — the standard times, the FG map, the LV panels' hours, each stage's capacity and calibration, the shift hours and the master switches — within the person's own admin or machines permission. Every figure the app plans with is built on these: each change is undoable from its card" },
      { key: "ai.act.dashboards", label: "AI — the dashboards' layout", desc: "The assistant may arrange the dashboards for everyone on this person's word: hide, show and move a dashboard's tiles and charts, add a chart of its own from a query, hide a filter or set its default — each change runs at once and can be undone. The figures the dashboards show never change" },
      { key: "ai.act.stores", label: "AI — its own tables", desc: "The assistant may make tables of its own on this person's word — \"keep a store of the extra units fabrication made\" — with the columns and rules they give, and add, change and remove their rows (filled from a BOM, an order or what the person tells it). Anyone the assistant is opened to can read them, and it answers from them at once. Removing rows, or deleting a whole table when the person asks, needs AI — deletions and waits for an approval like any deletion; every change is undoable from its card" },
      { key: "ai.act.import", label: "AI — imports", desc: "The assistant may import a file this person attaches in its chat — a monthly or weekly plan, a Daily-log sheet or the store's stock sheet — after showing what the import would do. Each still needs the person's own import permission for it, and runs at once, undoable from its card" },
      { key: "ai.act.delete", label: "AI — deletions", desc: "The assistant may prepare deletions (log rows, scenarios, queue lines, holidays …). A deletion always waits for an explicit approval, whatever else is ticked, and the assistant's log keeps what it removed" },
      { key: "ai.automations", label: "AI — automations and scheduled reports", desc: "Create automations with the assistant — \"when this happens, tell that person\", \"every working day at 7:30 send me a report on …\". They run as this person, with this person's permissions, and stop when those are taken away. It also sends messages for this person when asked — to colleagues' inboxes or in the team chat" },
      { key: "ai.automations.act", label: "AI — automations may change data", desc: "An automation of this person may change data as the person could — each change runs at once, undoable from the person's AI inbox; a deletion waits there for approval" },
      { key: "ai.ring", label: "AI — quick ring", desc: "Open the assistant's ring from any page — a middle click on a computer, a long press on an empty spot on a phone: up to sixteen tiles on two rings (the plant's from Settings, or the person's own): the assistant's, each opening it on that tile, and pages opened at once. Only what is open to the person shows — the tiles their assistant can do and the pages their menus list" },
      { key: "ai.suggestions", notify: true, label: "AI — daily review and suggestions", desc: "Not an access right but a notification: every working morning the assistant reviews the plant for this person and sends its suggestions to their AI inbox, each with the change ready to approve. Ticked per person" },
    ],
  },
];

const BASE_PERMISSIONS: PermDef[] = PERM_CATEGORIES.flatMap((c) => c.perms);

// ---- the assistant, right by right ----

/** "ai.off.<key>": the assistant may not use the person's own <key> for them. */
export const AI_BLOCK_PREFIX = "ai.off.";

/** The person's own rights the assistant can be kept off, one by one — every
 *  access right but the assistant's own keys. Without a block the assistant
 *  may use each right the person holds (within its kinds of change). */
export const AI_MIRRORED_KEYS: readonly string[] = BASE_PERMISSIONS.filter((p) => !p.notify && !p.optIn && !p.key.startsWith("ai.")).map((p) => p.key);

const AI_BLOCK_DEFS: PermDef[] = AI_MIRRORED_KEYS.map((k) => {
  const d = BASE_PERMISSIONS.find((p) => p.key === k)!;
  return { key: `${AI_BLOCK_PREFIX}${k}`, aiBlock: true, label: `AI kept off — ${d.label}`, desc: `The assistant may not use "${d.label}" for this person — not in a chat, an automation or a background job — though they still may themselves.` };
});

export const PERMISSIONS: PermDef[] = [...BASE_PERMISSIONS, ...AI_BLOCK_DEFS];

export const PERM_KEYS = new Set(PERMISSIONS.map((p) => p.key));

/** The key that records a transformer's Delivered. */
const TR_DELIVERED_PERM = "tracker.delivered";
/** Gates nobody holds: hasPerm refuses them to everyone, admins included (an
 *  unknown key is otherwise an admin's). None now. */
export const SEALED_PERM_KEYS: ReadonlySet<string> = new Set<string>();

/** Every access right (no notifications, no opt-in choices) — what an admin
 *  starts ticked with, and what the owner holds without ticking. */
export const ACCESS_PERM_KEYS = PERMISSIONS.filter((p) => !p.notify && !p.optIn && !p.aiBlock).map((p) => p.key);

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

/** The keys that schedule a bay's shared machines, one per line: the
 *  transformers' (the bay's own) and the panels' (the LV stage the bay
 *  works) — null where the bay takes no panels. */
export function bayPermKeys(bay: string): { tr: string; lv: string | null } {
  const stage = lvStageAt(bay);
  return { tr: deptPermKey(bay), lv: stage ? ledgerPermKey(stage, LV_ITEM) : null };
}

/** The key that schedules one line on a bay's machines — puts it on, moves,
 *  starts, splits, takes it off, ticks it done. The machines are shared, so
 *  the LINE decides, never the bay: a panel's line the LV key, anything
 *  else the bay's. Null for a panel on a bay that takes none. */
export function machineLinePermKey(bay: string, item: string): string | null {
  const keys = bayPermKeys(bay);
  return isLvItem(item) ? keys.lv : keys.tr;
}

/** What one account may schedule on a bay's shared machines, line by line. */
export interface BayAccess {
  tr: boolean;
  lv: boolean;
}

export function mayScheduleLine(access: BayAccess, item: string): boolean {
  return isLvItem(item) ? access.lv : access.tr;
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
 *  quantity, its priority flag, importing plans, the Close-out log — one key per
 *  product line. */
export function linePermKey(line: string, job: "status" | "qty" | "priority" | "import" | "closeout"): string {
  if (line === "LV") return `lv.${job}`;
  return { status: "tracker.status", qty: "tracker.qty", priority: "tracker.priority", import: "plans.import", closeout: "closeout.edit" }[job];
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

// ---- the assistant's keys: kept on AI assistant settings, apart from the rest ----

/** The keys of what the assistant may do for a person — edited on AI
 *  assistant settings, never on Users & Permissions. */
export const AI_PERM_KEYS: readonly string[] = PERMISSIONS.filter((p) => p.key.startsWith("ai.")).map((p) => p.key);
const AI_SET = new Set(AI_PERM_KEYS);

/** The assistant's keys as AI assistant settings groups them. */
export const AI_PERM_GROUPS: { title: string; keys: string[] }[] = [
  { title: "Changes it may prepare", keys: ["ai.act.tracker", "ai.act.machines", "ai.act.simulator", "ai.act.data", "ai.act.material", "ai.act.setup", "ai.act.dashboards", "ai.act.stores", "ai.act.import", "ai.act.delete"] },
  { title: "Automations", keys: ["ai.automations", "ai.automations.act"] },
  { title: "Choices", keys: ["ai.ring", "ai.suggestions"] },
];

export function isAiPerm(key: string): boolean {
  return AI_SET.has(key);
}

/** The block that keeps the assistant off one of the person's rights. */
export const aiBlockKey = (key: string) => `${AI_BLOCK_PREFIX}${key}`;

/** The person's own rights each kind of change works through — what its
 *  tools and the screens' actions they run check — so AI assistant settings
 *  lists each right under the kinds it serves. A right can serve several
 *  (a department's key records its column AND schedules its machines); it
 *  stays one tick (its ai.off.<key>) wherever it is shown. Display only: the
 *  checks themselves stay with each tool and action. */
const DEPT_RECORD = ["cut.edit", "welding.edit", "tracker.shp", "painting.edit", "tracker.delivered"];
const LV_RECORD = ["lv.punching", "lv.bending", "lv.painting", "lv.tracker.delivered"];
export const AI_AREA_RIGHTS: Readonly<Record<string, readonly string[]>> = {
  "ai.act.tracker": [...DEPT_RECORD, "tracker.status", "tracker.components", "tracker.qty", "tracker.priority", "tracker.push", ...LV_RECORD, "lv.status", "lv.qty", "lv.priority"],
  // the bays' shared machines: each line by its own key (bayPermKeys), and the machines' rules
  "ai.act.machines": [...DEPTS.flatMap((b) => { const k = bayPermKeys(b); return k.lv ? [k.tr, k.lv] : [k.tr]; }), "machines.manage"],
  "ai.act.simulator": ["simulator.edit"],
  "ai.act.data": ["closeout.edit", "lv.closeout", "stock.edit", "consumables.edit", "shifts.cut", "shifts.welding", "shifts.shotblast", "shifts.painting", "shifts.lv", "calendar.manage", "workers.manage", "machines.manage"],
  "ai.act.material": [MATERIAL_ACTUAL_PERM, MATERIAL_REMOVE_PERM],
  "ai.act.setup": ["machines.manage"],
  "ai.act.dashboards": [],
  // its own tables need no right of the person's: the key alone opens them
  "ai.act.stores": [],
  "ai.act.import": ["plans.import", "lv.import", "stock.edit"],
  "ai.act.delete": [],
};

/** The person's own rights no kind of change works through — the assistant
 *  reads with them or gives tasks — listed apart, still one tick each. */
export const AI_RIGHTS_APART: readonly string[] = AI_MIRRORED_KEYS.filter((k) => !Object.values(AI_AREA_RIGHTS).some((ks) => ks.includes(k)));

/** The rights the assistant may use for this person: theirs, less the ones
 *  the owner kept it off (AI assistant settings). */
export function aiUsablePerms(perms: ReadonlySet<string>): Set<string> {
  const out = new Set<string>();
  for (const k of perms) if (!perms.has(aiBlockKey(k))) out.add(k);
  return out;
}

/** A stored key list with its assistant keys replaced by `ai` — the rest of
 *  the person's keys stay exactly as they were. Unknown keys are dropped. */
export function withAiPerms(csv: string, ai: Iterable<string>): string {
  const rest = [...parsePerms(csv)].filter((k) => !AI_SET.has(k));
  return serializePerms([...rest, ...[...ai].filter((k) => AI_SET.has(k))]);
}

/** A stored key list with everything but its assistant keys replaced by
 *  `keys` — what Users & Permissions saves, leaving the assistant's alone. */
export function withoutAiChange(csv: string, keys: Iterable<string>): string {
  const ai = [...parsePerms(csv)].filter((k) => AI_SET.has(k));
  return serializePerms([...[...keys].filter((k) => !AI_SET.has(k)), ...ai]);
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
