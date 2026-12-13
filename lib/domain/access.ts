// Who may do what: one matrix (#272, ADR 0034, docs/permissions.md). An ACTION is the screen it lives on, the key it
// needs (if any) and the lines it applies to; `can(who, action, line)` is the one check every server action, route and
// assistant tool asks. Sight comes from the hidden screens (lib/domain/tabs.ts), keys from the catalogue
// (lib/domain/permissions.ts); the server builds `who` for a signed-in account (lib/server/access.ts).
//
// Pure: no server, no database.

import { PRODUCT_LINES, type ProductLine } from "./lines";
import { linePermKey, RECORD_PERM } from "./permissions";
import { canSeePath } from "./tabs";

/** What `can` needs to know about someone: the screens hidden from them and the keys they hold. */
export interface Who {
  hidden: ReadonlySet<string>;
  holds(key: string): boolean;
}

export interface ActionDef {
  /** What it is, as docs/permissions.md lists it. */
  label: string;
  /** The screen it lives on (a path; a route the lines share is that line's screen). */
  screen: string;
  /** The key it needs (per line where each line has its own); none for a read. */
  key?: string | ((line: ProductLine) => string);
}

export const ACTIONS = {
  // ---- recording (Record papers on the Plan Tracker bar; the Log's fix / void) ----
  "papers.record": { label: "Record papers: type, review and Confirm a line's production rows", screen: "/tracker", key: RECORD_PERM },
  "papers.fix": { label: "Fix, void or put back a recorded row on the Log", screen: "/log", key: RECORD_PERM },
  "log.read": { label: "Read the Log: the recorded rows and their kept papers", screen: "/log" },
  // ---- the Plan Tracker ----
  "tracker.read": { label: "Read a line's Plan Tracker: its figures (the assistant's too) and an MO's parts (made / left / missing)", screen: "/tracker" },
  "planLibrary.read": { label: "Read the planning library: models, cut parts, gaps, sheet cut times, laser cut parameters, fin rates (Admin › Planning library)", screen: "/admin/library" },
  "planLibrary.edit": { label: "Change the planning library: add, change or delete a row of its tables (Admin › Planning library)", screen: "/admin/library", key: "planLibrary.edit" },
  "partsMap.edit": { label: "Read and change a line's parts maps: seed a BOM's from the library, edit, add, void or put back a map line (Admin › Planning library › Parts maps)", screen: "/tracker", key: (line) => linePermKey(line, "import") },
  // ---- Planning (the cutting planner, TR) ----
  "planning.plan": { label: "Plan the TR cutting week with the planner: its Manual plan (open, edit, check), and the cards that build a plan from it, change a plan's batch sizes, nest its days or plan an accepted plan again (the assistant's planner tools)", screen: "/planning", key: "planning.use" },
  "machinePlan.read": { label: "Read the Machine plan (the accepted TR cutting plan, ticked by the papers) how it compares with the weekly sheet and the plate it needs (the assistant's compare_week_plans, get_material_need)", screen: "/cutplan" },
  "laserTimes.read": { label: "Read how long the lasers really take: the cutting papers against the hours each laser worked, and the speed setting and handling per sheet they give (the assistant's get_laser_times)", screen: "/admin/plant" },
  "plant.lasers": { label: "Put a laser's speed setting and handling per sheet, as its papers give them, in Plant setup (the assistant's propose_laser_times card)", screen: "/admin/plant", key: "plant.manage" },
  // ---- the Dashboard ----
  "report.read": { label: "Read the production report (the Dashboard's figures)", screen: "/dashboard" },
  "report.delays": { label: "Type a delayed MO's delay reason, recovery plan and expected date on the Management report", screen: "/dashboard", key: "report.delays" },
} as const satisfies Record<string, ActionDef>;

export type Action = keyof typeof ACTIONS;
export const ACTION_IDS = Object.keys(ACTIONS) as Action[];

const def = (action: Action): ActionDef => ACTIONS[action];
export const keyOf = (d: ActionDef, line: ProductLine) => (typeof d.key === "function" ? d.key(line) : d.key);

/** Whether someone sees where `action` lives (no key asked): on `line`, or on any of its lines when none is given. */
export function canSee(hidden: ReadonlySet<string>, action: Action, line: ProductLine | null = null): boolean {
  const { screen } = def(action);
  const on = (l: ProductLine) => canSeePath(hidden, screen, l);
  return line ? on(line) : PRODUCT_LINES.some(on);
}

/** Whether someone may do `action`: on `line`, or on at least one of its lines when none is given. */
export function can(who: Who, action: Action, line: ProductLine | null = null): boolean {
  const d = def(action);
  const on = (l: ProductLine) => canSee(who.hidden, action, l) && (!d.key || who.holds(keyOf(d, l)!));
  return line ? on(line) : PRODUCT_LINES.some(on);
}

/** The lines on which someone may do `action`. */
export const linesFor = (who: Who, action: Action): ProductLine[] => PRODUCT_LINES.filter((l) => can(who, action, l));

/** The matrix as docs/permissions.md shows it (generated: `npm run access:doc`). */
function accessTable(): string {
  const rows = ACTION_IDS.map((id) => {
    const d = def(id), lines = PRODUCT_LINES;
    const key = !d.key ? "none" : typeof d.key === "string" ? `\`${d.key}\`` : lines.map((l) => `\`${keyOf(d, l)}\``).join(" / ");
    return `| \`${id}\` | ${d.label} | \`${d.screen}\` | ${key} | ${lines.join(", ")} |`;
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
