// Who may do what: one matrix (#272, ADR 0034, docs/permissions.md). An ACTION is the screen it lives on, the key it
// needs (if any) and the lines it applies to; `can(who, action, line)` is the one check every server action, route and
// assistant tool asks. Sight comes from the hidden screens (lib/domain/tabs.ts), keys from the catalogue
// (lib/domain/permissions.ts); the server builds `who` for a signed-in account (lib/server/access.ts).
//
// Pure: no server, no database.

import { PRODUCT_LINES, type ProductLine } from "./lines";
import { linePermKey, MATERIAL_ACTUAL_PERM, MATERIAL_HISTORY_PERM, MATERIAL_REMOVE_PERM, RECORD_PERM } from "./permissions";
import { canSeePath, seesMaterial } from "./tabs";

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
  /** Who sees it where the screen alone cannot say (one of several screens, a part of a sheet) — `where` in words. */
  sees?: (hidden: ReadonlySet<string>) => boolean;
  where?: string;
  /** The key it needs (per line where each line has its own); none for a read. */
  key?: string | ((line: ProductLine) => string);
  /** The lines it applies to (all three when left out). */
  lines?: readonly ProductLine[];
}

const TR_ONLY = ["TR"] as const satisfies readonly ProductLine[];
/** The transformers' material: the Material tab, or the 🧱 on the transformers' Plan Tracker. */
const MATERIAL = { screen: "/material", sees: seesMaterial, where: "`/material`, or the 🧱 on the TR Plan Tracker", lines: TR_ONLY } as const;

export const ACTIONS = {
  // ---- recording (Read papers on the Plan Tracker bar; the Log's fix / void) ----
  "papers.record": { label: "Read papers: read, review and Confirm a line's production rows", screen: "/tracker", key: RECORD_PERM },
  "papers.fix": { label: "Fix, void or put back a recorded row on the Log", screen: "/log", key: RECORD_PERM },
  "log.read": { label: "Read the Log: the recorded rows and their kept papers", screen: "/log" },
  // ---- the Plan Tracker ----
  "tracker.read": { label: "Read a line's Plan Tracker: its figures (the assistant's too), an MO's parts (made / left / missing) and a BOM's drawing & nesting history", screen: "/tracker" },
  "prep.mark": { label: "Mark a BOM's drawing & nesting ready", screen: "/tracker", key: (line) => linePermKey(line, "prep") },
  "partsMap.edit": { label: "Read and change a line's parts maps: seed a BOM's from the library, edit, add, void or put back a map line (Plan orders › Parts maps)", screen: "/tracker", key: (line) => linePermKey(line, "import") },
  // ---- the transformers' material (the Material tab, or the 🧱 on the transformers' Plan Tracker) ----
  "material.read": { label: "Read an order's material (the 🧱, the Material tab)", ...MATERIAL },
  "material.enter": { label: "Enter the material one unit takes (the 🧱)", ...MATERIAL, key: MATERIAL_ACTUAL_PERM },
  "material.remove": { label: "Remove a material entry", ...MATERIAL, key: MATERIAL_REMOVE_PERM },
  "material.history": { label: "Read the old nesting sheet's history (the assistant)", screen: "/material", key: MATERIAL_HISTORY_PERM, lines: TR_ONLY },
  // ---- the Dashboard ----
  "report.read": { label: "Read the production report (the Dashboard's figures)", screen: "/dashboard" },
} as const satisfies Record<string, ActionDef>;

export type Action = keyof typeof ACTIONS;
export const ACTION_IDS = Object.keys(ACTIONS) as Action[];

const def = (action: Action): ActionDef => ACTIONS[action];
const linesOf = (d: ActionDef): readonly ProductLine[] => d.lines ?? PRODUCT_LINES;
export const keyOf = (d: ActionDef, line: ProductLine) => (typeof d.key === "function" ? d.key(line) : d.key);

/** Whether someone sees where `action` lives (no key asked): on `line`, or on any of its lines when none is given. */
export function canSee(hidden: ReadonlySet<string>, action: Action, line: ProductLine | null = null): boolean {
  const d = def(action);
  const on = (l: ProductLine) => linesOf(d).includes(l) && (d.sees ? d.sees(hidden) : canSeePath(hidden, d.screen, l));
  return line ? on(line) : linesOf(d).some(on);
}

/** Whether someone may do `action`: on `line`, or on at least one of its lines when none is given. */
export function can(who: Who, action: Action, line: ProductLine | null = null): boolean {
  const d = def(action);
  const on = (l: ProductLine) => canSee(who.hidden, action, l) && (!d.key || who.holds(keyOf(d, l)!));
  return line ? on(line) : linesOf(d).some(on);
}

/** The lines on which someone may do `action`. */
export const linesFor = (who: Who, action: Action): ProductLine[] => linesOf(def(action)).filter((l) => can(who, action, l));

/** The matrix as docs/permissions.md shows it (generated: `npm run access:doc`). */
function accessTable(): string {
  const rows = ACTION_IDS.map((id) => {
    const d = def(id), lines = linesOf(d);
    const key = !d.key ? "none" : typeof d.key === "string" ? `\`${d.key}\`` : lines.map((l) => `\`${keyOf(d, l)}\``).join(" / ");
    return `| \`${id}\` | ${d.label} | ${d.where ?? `\`${d.screen}\``} | ${key} | ${lines.join(", ")} |`;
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
