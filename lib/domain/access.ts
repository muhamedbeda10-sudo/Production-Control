// Who may do what: one matrix (#272, ADR 0034, docs/permissions.md). An ACTION is the screen it lives on, the key it
// needs (if any) and the lines it applies to; `can(who, action, line)` is the one check every server action, route and
// assistant tool asks. Sight comes from the hidden screens (lib/domain/tabs.ts), keys from the catalogue
// (lib/domain/permissions.ts); the server builds `who` for a signed-in account (lib/server/access.ts).
//
// Pure: no server, no database.

import { PRODUCT_LINES, type ProductLine } from "./lines";
import { linePermKey, RECORD_PERM } from "./permissions";
import { canSeePath } from "./tabs";

/** What `can` needs to know about someone: the screens hidden from them, the keys they hold and their standing. */
export interface Who {
  hidden: ReadonlySet<string>;
  holds(key: string): boolean;
  /** The one account that owns the app. */
  owner?: boolean;
  /** An admin account (the owner's standing aside). */
  admin?: boolean;
}

export interface ActionDef {
  /** What it is, as docs/permissions.md lists it. */
  label: string;
  /** The screen it lives on (a path; a route the lines share is that line's screen). */
  screen: string;
  /** Where its screen is one for all lines (the Log): the screen that says which lines it reaches (a line's Plan Tracker). */
  lineScreen?: string;
  /** The key it needs (per line where each line has its own); none for a read. */
  key?: string | ((line: ProductLine) => string);
  /** The standing it needs besides: the owner's alone (accounts, flags), or an admin's (the plant's settings). */
  who?: "owner" | "admin";
}

export const ACTIONS = {
  // ---- recording (Record papers on the Plan Tracker bar; the Log's fix / void) ----
  "papers.record": { label: "Record papers: a line's production rows typed off a paper, on an approval card (the API's propose_record_papers)", screen: "/tracker", key: RECORD_PERM },
  "papers.fix": { label: "Fix, void or put back a recorded row on the Log, on a line whose Plan Tracker is seen (the API's propose_log_change)", screen: "/log", lineScreen: "/tracker", key: RECORD_PERM },
  "mtr.sync": { label: "Send the MTR sheet's rows (the API's POST /api/v1/mtr, the same sync and checks as n8n's hourly call), and read the sync's runs", screen: "/log", key: "mtr.sync" },
  "log.read": { label: "Read the Log: the recorded rows and their kept papers", screen: "/log" },
  // ---- the Plan Tracker ----
  "tracker.read": { label: "Read a line's Plan Tracker: its figures (the assistant's too) and an MO's parts (made / left / missing)", screen: "/tracker" },
  "planLibrary.read": { label: "Read the planning library: models, cut parts, gaps, sheet cut times, laser cut parameters, fin rates (Admin › Planning library)", screen: "/admin/library" },
  "planLibrary.edit": { label: "Change the planning library: add, change or delete a row of its tables (Admin › Planning library)", screen: "/admin/library", key: "planLibrary.edit" },
  "plans.file": { label: "Bring a line's monthly plan file into its plan: review, then save (the API's propose_plan_file and propose_plan_order)", screen: "/tracker", key: (line) => linePermKey(line, "import") },
  "plans.weekly": { label: "Import the TR weekly delivery plan: a dry run, then the import (Orders Registry; the API's propose_weekly_plan)", screen: "/orders", key: "plans.import", who: "admin" },
  "partsMap.edit": { label: "Read and change a line's parts maps: seed a BOM's from the library, edit, add, void or put back a map line (Admin › Planning library › Parts maps)", screen: "/tracker", key: (line) => linePermKey(line, "import") },
  "trace.read": { label: "Read Trace: an order's papers, placements and figures, explained", screen: "/trace" },
  "orders.read": { label: "Read the Orders Registry: the plan orders and their customers", screen: "/orders" },
  "closeout.write": { label: "Change Closing rows: the ERP MO typed, the status, a note (the rows' line Closing key; the API's propose_closing_rows)", screen: "/closeout" },
  "closeout.read": { label: "Read Closing: the orders' closing status and notes (the assistant's closing reads)", screen: "/closeout" },
  "shifts.noProduction": { label: "Tick or untick a department shift's No production on Shifts (the department's attendance right; the API's propose_no_production)", screen: "/shifts" },
  "shifts.stops": { label: "Record or end a machine stop on Shifts (the department's shift key; the API's propose_machine_stop / propose_stop_end)", screen: "/shifts" },
  "shifts.read": { label: "Read Shifts: the attendance and the machines' stops (the assistant's shift reads)", screen: "/shifts" },
  // ---- Planning (the cutting planner, TR) ----
  "planning.read": { label: "Open Planning (the TR cutting planner's own screens, through the app)", screen: "/planning" },
  "planning.plan": { label: "Plan the TR cutting week with the planner: its Manual plan (open, edit, check), and the cards that build a plan from it, change a plan's batch sizes, nest its days or plan an accepted plan again (the assistant's planner tools)", screen: "/planning", key: "planning.use" },
  "machinePlan.read": { label: "Read the Machine plan (the accepted TR cutting plan, ticked by the papers) how it compares with the weekly sheet and the plate it needs (the assistant's compare_week_plans, get_material_need)", screen: "/cutplan" },
  "machinePlan.import": { label: "Bring a Planning plan into the Machine plan (TR), match its machines, or remove it", screen: "/cutplan", key: "cutplan.import" },
  "laserTimes.read": { label: "Read how long the lasers really take: the cutting papers against the hours each laser worked, and the speed setting and handling per sheet they give (the assistant's get_laser_times)", screen: "/admin/plant" },
  "plant.lasers": { label: "Put a laser's speed setting and handling per sheet, as its papers give them, in Plant setup (the assistant's propose_laser_times card)", screen: "/admin/plant", key: "plant.manage" },
  // ---- the Dashboard ----
  "report.read": { label: "Read the production report (the Dashboard's figures)", screen: "/dashboard" },
  "report.delays": { label: "Type a delayed MO's delay reason, recovery plan and expected date on the Management report", screen: "/dashboard", key: "report.delays" },
  // ---- the app's own setup (ADR 0080: the owner's Claude works these through the API too) ----
  "accounts.manage": { label: "Manage the accounts: make one, change its admin standing, keys, screens and WhatsApp number, deactivate, delete or set its password (Admin › Users & Permissions)", screen: "/admin/users", who: "owner" },
  "flags.manage": { label: "Switch a feature flag: off, the owner only, chosen accounts or everyone (Admin › Feature flags)", screen: "/admin/flags", who: "owner" },
  "workers.manage": { label: "Manage the production workers: add, change, deactivate or delete one, their vacation and usual shifts (Production workers)", screen: "/admin/workers", key: "workers.manage" },
  "settings.shiftHours": { label: "Set what the plant's shifts and their overtime are worth in hours (Production workers › Shift hours)", screen: "/admin/workers", who: "admin" },
} as const satisfies Record<string, ActionDef>;

export type Action = keyof typeof ACTIONS;
export const ACTION_IDS = Object.keys(ACTIONS) as Action[];

const def = (action: Action): ActionDef => ACTIONS[action];
export const keyOf = (d: ActionDef, line: ProductLine) => (typeof d.key === "function" ? d.key(line) : d.key);

/** Whether someone sees where `action` lives (no key asked): on `line`, or on any of its lines when none is given. */
export function canSee(hidden: ReadonlySet<string>, action: Action, line: ProductLine | null = null): boolean {
  const { screen, lineScreen } = def(action);
  const on = (l: ProductLine) => canSeePath(hidden, screen, l) && (!lineScreen || canSeePath(hidden, lineScreen, l));
  return line ? on(line) : PRODUCT_LINES.some(on);
}

/** Whether someone may do `action`: on `line`, or on at least one of its lines when none is given. */
export function can(who: Who, action: Action, line: ProductLine | null = null): boolean {
  const d = def(action);
  const standing = d.who === "owner" ? !!who.owner : d.who === "admin" ? !!(who.admin || who.owner) : true;
  if (!standing) return false;
  const on = (l: ProductLine) => canSee(who.hidden, action, l) && (!d.key || who.holds(keyOf(d, l)!));
  return line ? on(line) : PRODUCT_LINES.some(on);
}

/** The lines on which someone may do `action`. */
export const linesFor = (who: Who, action: Action): ProductLine[] => PRODUCT_LINES.filter((l) => can(who, action, l));

/** The matrix as docs/permissions.md shows it (generated: `npm run access:doc`). */
function accessTable(): string {
  const rows = ACTION_IDS.map((id) => {
    const d = def(id), lines = PRODUCT_LINES;
    const key = d.who === "owner" ? "the owner only" : d.who ? "an admin" : !d.key ? "none" : typeof d.key === "string" ? `\`${d.key}\`` : lines.map((l) => `\`${keyOf(d, l)}\``).join(" / ");
    return `| \`${id}\` | ${d.label} | \`${d.screen}\`${d.lineScreen ? ` (lines: \`${d.lineScreen}\`)` : ""} | ${key} | ${lines.join(", ")} |`;
  });
  return ["| Action | What | Screen | Key | Lines |", "| --- | --- | --- | --- | --- |", ...rows].join("\n");
}

const DOC_START = "<!-- access matrix: generated by `npm run access:doc` from lib/domain/access.ts -->";
const DOC_END = "<!-- end of the access matrix -->";

/** docs/permissions.md with its matrix block written from ACTIONS (the block added at the end when it has none). */
export function accessDoc(doc: string): string {
  const block = `${DOC_START}\n${accessTable()}\n${DOC_END}`;
  const a = doc.indexOf(DOC_START), b = doc.indexOf(DOC_END);
  return a >= 0 && b > a ? doc.slice(0, a) + block + doc.slice(b + DOC_END.length) : `${doc.trimEnd()}\n\n${block}\n`;
}
