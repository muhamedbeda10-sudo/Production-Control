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
  // ---- recording (the API's cards; the fix / void in Records) ----
  "papers.record": { label: "Record papers: a line's production rows typed off a paper, on an approval card (the API's propose_record_papers)", screen: "/orders", key: RECORD_PERM },
  "papers.fix": { label: "Fix, void or put back a recorded row in Records, on a line whose Orders is seen (the API's propose_log_change)", screen: "/records", lineScreen: "/orders", key: RECORD_PERM },
  "mtr.sync": { label: "Send the MTR sheet's rows (the API's POST /api/v1/mtr, the same sync and checks as n8n's hourly call), and read the sync's runs", screen: "/records", key: "mtr.sync" },
  "log.read": { label: "Read Records: the recorded rows and their kept papers", screen: "/records" },
  "quality.accept": { label: "Accept a Data quality finding that will not be fixed, with its reason, or put it back on the list (the API's propose_quality_accept)", screen: "/records", key: RECORD_PERM },
  // ---- the orders ----
  "tracker.read": { label: "Read a line's orders: its figures (the assistant's too) and an MO's parts (made / left / missing)", screen: "/orders" },
  "planLibrary.read": { label: "Read the configuration: the gaps and the factory settings (Setup › Configuration)", screen: "/admin/library" },
  "planLibrary.edit": { label: "Change the configuration: add, change or delete a row of its tables (Setup › Configuration)", screen: "/admin/library", key: "planLibrary.edit" },
  "plans.file": { label: "Bring a line's monthly plan file into its plan: review, then save (the API's propose_plan_file and propose_plan_order)", screen: "/orders", key: (line) => linePermKey(line, "import") },
  "plans.weekly": { label: "Import the TR weekly delivery plan: a dry run, then the import (the API's propose_weekly_plan; the Orders screen left 15-12)", screen: "/orders", key: "plans.import", who: "admin" },
  "partsMap.edit": { label: "Read and change a line's parts maps: edit, add, void or put back a map line (Setup › Parts maps)", screen: "/orders", key: (line) => linePermKey(line, "import") },
  "trace.read": { label: "Read an order's page: its papers, placements and figures, explained", screen: "/trace" },
  "closeout.write": { label: "Change Closing rows: the ERP MO typed, the status, a note (the rows' line Closing key; the API's propose_closing_rows)", screen: "/handover" },
  "closeout.read": { label: "Read Closing: the orders' closing status and notes (the assistant's closing reads)", screen: "/handover" },
  "shifts.noProduction": { label: "Tick or untick a department shift's No production in Records (the department's attendance right; the API's propose_no_production)", screen: "/shifts" },
  "shifts.stops": { label: "Record, end, fix or delete a machine stop in Records (the department's shift key; the API's propose_machine_stop / propose_stop_end / propose_stop_fix / propose_stop_delete)", screen: "/shifts" },
  "shifts.read": { label: "Read the attendance and the machines' stops (the assistant's shift reads)", screen: "/shifts" },
  "report.fastAction": { label: "Type on the Fast Action Meeting sheet: a figure, a target, a note or a remark of a day (the API's propose_fast_action)", screen: "/reports", key: "report.delays" },
  "orders.ask": { label: "Ask a department for units of an order by a day, ask again or cancel it (the API's propose_ask / propose_ask_end)", screen: "/orders", key: "report.delays" },
  "plans.machines": { label: "Arrange the machines' queues, set their crews, and approve a day's machine plan or take it back (the API's propose_machine_queue, propose_machine_crew and propose_machine_day)", screen: "/orders", who: "admin" },
  // ---- Reports (ADR 0107) ----
  "report.read": { label: "Read the reports (every report, their Excel and PDF; the API's get_reports, run_report)", screen: "/reports" },
  "report.delays": { label: "Type a delayed MO's delay reason, recovery plan and expected date on a report's orders table", screen: "/reports", key: "report.delays" },
  "report.define": { label: "Add, change, order or remove a report: its definition (the API's propose_report / propose_report_remove cards)", screen: "/reports", who: "owner" },
  "views.define": { label: "Set the look of a table on this account: its sort, filters, columns and saved views, and what the card over a thing holds (the API's propose_table_look and propose_card_pieces, propose_cards_shown, ADR 0137, #1370)", screen: "/admin/users", who: "owner" },
  "macros.keep": { label: "Run the round menu's macros, and make, change or remove one's own (the ring, the search, and the API's propose_macro card)", screen: "/today" },
  // ---- the assistant beside the pages (ADR 0142) ----
  "assistant.use": { label: "Ask the assistant beside the pages, keep one's own talks with it and what it is to remember (the API's propose_assistant_keep and propose_assistant_forget)", screen: "/today", who: "owner" },
  "assistant.limit": { label: "Set the assistant's limit for a month", screen: "/today", who: "owner" },
  // ---- the app's own setup (ADR 0080: the owner's Claude works these through the API too) ----
  "accounts.manage": { label: "Manage the accounts: make one, change its admin standing, keys and screens, deactivate, delete or set its password (Admin › Users & Permissions)", screen: "/admin/users", who: "owner" },
  "settings.shiftHours": { label: "Set what the plant's shifts and their overtime are worth in hours, and the days off (Setup › Factory settings › Shift hours)", screen: "/admin/library", who: "admin" },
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
