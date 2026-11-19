// Which screens an account sees. The owner ticks them per person on Users &
// Permissions — admins included. A screen off for someone leaves their menu,
// their view switches and, opened by its address, sends them to the first
// screen they do see. Writes stay with the permission keys; this is sight.
//
// Stored as the HIDDEN ones (User.hiddenTabs, CSV of ids), so an account
// nobody has touched keeps seeing everything, and a screen added later shows
// for everyone until it is ticked off.

import { hrefWithLine, lineParam, LINE_PARAM, PRODUCT_LINES, type ProductLine } from "./lines";

export interface TabDef {
  id: string;
  label: string;
  /** Where it lives: "/" is the home page alone; any other path covers what is
   *  under it. None for a right with no screen of its own (the what-ifs, the
   *  assistant's alone) — ticking it off still closes it to the assistant. */
  paths: string[];
  /** A screen that shares its route with the other line's (painting, the
   *  Plan Tracker): it covers the route only while the address names this
   *  line, and wins over the route's own screen then. */
  line?: ProductLine;
}

/** Parts of the transformers' Plan Tracker sheets (monthly and weekly)
 *  switched off per account like a screen: the Close-out column, the Delivered
 *  column, and the 🧱 beside each order with its filter. */
export const TRACKER_CLOSEOUT_TAB = "tracker.closeout-col";
export const TRACKER_DELIVERED_TAB = "tracker.dlvd-col";
export const TRACKER_MATERIAL_TAB = "tracker.material";

/** The LV panels' Plan Tracker is a screen of its own (the same route on
 *  `?line=LV`), switched on and off apart from the transformers', and so are
 *  its Close-out and Delivered columns. The panels keep no 🧱. */
export const TRACKER_LV_TAB = "tracker.lv";
export const TRACKER_LV_CLOSEOUT_TAB = "tracker.lv-closeout-col";
export const TRACKER_LV_DELIVERED_TAB = "tracker.lv-dlvd-col";

/** Which of a line's Plan Tracker parts someone sees — each line by its own
 *  switches (the transformers' when no line is given). */
export function trackerPartsSeen(hidden: ReadonlySet<string>, line: ProductLine = "TR"): { closeout: boolean; delivered: boolean; material: boolean } {
  if (line === "LV") return { closeout: !hidden.has(TRACKER_LV_CLOSEOUT_TAB), delivered: !hidden.has(TRACKER_LV_DELIVERED_TAB), material: false };
  return { closeout: !hidden.has(TRACKER_CLOSEOUT_TAB), delivered: !hidden.has(TRACKER_DELIVERED_TAB), material: !hidden.has(TRACKER_MATERIAL_TAB) };
}


export const TABS: TabDef[] = [
  { id: "worklist.cut", label: "Fabrication worklist", paths: ["/worklist/cut"] },
  { id: "worklist.welding", label: "Welding worklist", paths: ["/worklist/welding"] },
  { id: "worklist.shotblast", label: "Shot Blast worklist", paths: ["/worklist/shotblast"] },
  { id: "worklist.painting", label: "Painting worklist", paths: ["/worklist/painting"] },
  // the panels' painting is the same route as the transformers', on ?line=LV
  { id: "worklist.lv-painting", label: "LV Painting worklist", paths: ["/worklist/painting"], line: "LV" },
  { id: "worklist.punching", label: "LV Punching worklist", paths: ["/worklist/punching"] },
  { id: "worklist.bending", label: "LV Bending worklist", paths: ["/worklist/bending"] },
  { id: "worklist.machines", label: "Machines worklist", paths: ["/worklist/machines"] },
  // the Floor's own view of both lines: the finished pieces standing in each bay, drawn in 3D
  { id: "floor3d", label: "3D Floor", paths: ["/floor"] },

  { id: "material", label: "Material", paths: ["/material"] },
  { id: "analytics", label: "Dashboards · Material", paths: ["/dashboards/material", "/analytics"] },
  // Physical Material and Consumables are places of the Material tab, each still switched on or off on its own
  { id: "physical", label: "Material · Physical Material", paths: ["/physical"] },
  // each dashboard of the Dashboards tab is seen with the screen it reads
  { id: "closeout", label: "Close-out log (Plan Tracker) and its dashboard", paths: ["/closeout", "/dashboards/closeout"] },
  { id: "consumables", label: "Material · Consumables (and its dashboard)", paths: ["/consumables", "/dashboards/consumables"] },
  // the dashboard's Production section is the shift log's figures
  { id: "shifts", label: "Shifts (and the dashboard's Production section)", paths: ["/shifts"] },
  { id: "chat", label: "Chat", paths: ["/chat"] },

  // the id stays "dashboard": an account the home page was switched off for keeps it off
  { id: "dashboard", label: "Dashboards · Planning & Production (home)", paths: ["/"] },
  // the id stays "tracker": the transformers' sheets (monthly and weekly), and the route when the address names no line
  { id: "tracker", label: "Plan Tracker — Transformers", paths: ["/tracker"] },
  // parts of the transformers' sheets, each switched off on its own (trackerPartsSeen) — no screen of their own
  { id: TRACKER_CLOSEOUT_TAB, label: "Plan Tracker — the Close-out column", paths: [] },
  { id: TRACKER_DELIVERED_TAB, label: "Plan Tracker — the Delivered column", paths: [] },
  { id: TRACKER_MATERIAL_TAB, label: "Plan Tracker — the 🧱 material and its filter", paths: [] },
  // the panels' Plan Tracker is the same route on ?line=LV — a screen of its own, with its own two columns
  { id: TRACKER_LV_TAB, label: "Plan Tracker — LV Panels", paths: ["/tracker"], line: "LV" },
  { id: TRACKER_LV_CLOSEOUT_TAB, label: "LV Plan Tracker — the Close-out column", paths: [] },
  { id: TRACKER_LV_DELIVERED_TAB, label: "LV Plan Tracker — the Delivered column", paths: [] },
  { id: "handover", label: "Daily log", paths: ["/handover"] },
  // the id stays "simulate": an account the Simulator was switched off for keeps the what-ifs off.
  // There is no screen any more — the assistant runs the what-ifs, and this keeps them closed to whom it is ticked off
  { id: "simulate", label: "What-ifs — asked of the assistant", paths: [] },

  { id: "orders", label: "Orders Registry", paths: ["/orders", "/import"] },
  { id: "calendar", label: "Factory calendar", paths: ["/calendar"] },
  { id: "settings", label: "Settings", paths: ["/admin/settings"] },
  { id: "history", label: "Change history", paths: ["/admin/history"] },
  { id: "workers", label: "Production workers", paths: ["/admin/workers"] },
  { id: "machines", label: "Machines & lines", paths: ["/admin/machines"] },
  { id: "standard-times", label: "Standard times & capacity", paths: ["/admin/standard-times"] },
];

/** Tabs that open only with a key of their own as well (lib/domain/permissions.ts):
 *  to whom lacks the key the tab is hidden, wherever the hidden screens are read
 *  (hiddenTabsOf). */
export const TAB_KEYS: Readonly<Record<string, string>> = {};

/** The screens hidden from someone: those switched off for them, and the keyed
 *  tabs whose key they lack. */
export function hiddenWithKeys(stored: string | null | undefined, holds: (key: string) => boolean): Set<string> {
  const hidden = parseHiddenTabs(stored);
  for (const [tab, key] of Object.entries(TAB_KEYS)) if (!holds(key)) hidden.add(tab);
  return hidden;
}

/** The Floor pages that are a machine board and nothing else: the panels'
 *  Punching, which is recorded on the Plan Tracker — there only while the
 *  plant plans by machine. Every other department's page records its
 *  department and stays either way; Fabrication's lists what the weekly plan
 *  asks of it, under its machine board while the plant plans by machine. */
export const MACHINE_ONLY_FLOOR_PAGES: ReadonlySet<string> = new Set(["/worklist/punching"]);

const TAB_IDS = new Set(TABS.map((t) => t.id));

/** The hidden tab ids out of the stored CSV — unknown ids dropped. */
export function parseHiddenTabs(csv: string | null | undefined): Set<string> {
  return new Set((csv ?? "").split(",").map((s) => s.trim()).filter((s) => TAB_IDS.has(s)));
}

export function serializeHiddenTabs(ids: Iterable<string>): string {
  return [...new Set(ids)].filter((s) => TAB_IDS.has(s)).sort().join(",");
}

/** The hidden screens out of the ticked ones — a form ticks what is seen. */
export function hiddenFromTicked(ticked: Iterable<string>): string {
  const seen = new Set(ticked);
  return serializeHiddenTabs(TABS.filter((t) => !seen.has(t.id)).map((t) => t.id));
}

const covers = (base: string, path: string) => (base === "/" ? path === "/" : path === base || path.startsWith(base + "/"));

/** The screen a path belongs to — null for one outside the catalog (login,
 *  trace, Users & Permissions), which every signed-in account keeps. The
 *  address's line (`?line=LV`) picks the panels' screen where both lines
 *  share a route; `line` gives it where the address carries none. */
export function tabForPath(pathname: string, line?: ProductLine | null): TabDef | null {
  const [rawPath, query] = pathname.split("#")[0].split("?");
  const path = rawPath || "/";
  // most addresses carry no query: read one only where there is
  const onLine = (query ? lineParam(new URLSearchParams(query).get(LINE_PARAM)) : null) ?? line ?? null;
  let best: { tab: TabDef; score: number } | null = null;
  for (const t of TABS) {
    if (t.line && t.line !== onLine) continue;
    for (const p of t.paths) {
      // the longer route wins; on the same route, the line's own screen
      const score = p.length * 2 + (t.line ? 1 : 0);
      if (covers(p, path) && (!best || score > best.score)) best = { tab: t, score };
    }
  }
  return best?.tab ?? null;
}

/** Whether someone sees the screen at `pathname` on any line — for a route
 *  the two lines have a screen each on (the Plan Tracker, Painting), what a
 *  page or a tool that serves both asks before it asks about one. */
export function seesOnAnyLine(hidden: ReadonlySet<string>, pathname: string): boolean {
  return PRODUCT_LINES.some((line) => canSeePath(hidden, pathname, line));
}

/** Whether someone sees the Plan Tracker of either line. */
export const seesAnyTracker = (hidden: ReadonlySet<string>): boolean => seesOnAnyLine(hidden, "/tracker");

/** A screen that holds another tab's figures is seen with that tab too: the
 *  home page is the plan (its own tab) and the floor's Production section
 *  (Shifts'), so an account that sees Shifts keeps the Production figures
 *  with the home page off — the page then shows that section alone. */
const ALSO_SEEN_WITH: Readonly<Record<string, string>> = { dashboard: "shifts" };

export function canSeePath(hidden: ReadonlySet<string>, pathname: string, line?: ProductLine | null): boolean {
  const t = tabForPath(pathname, line);
  if (!t || !hidden.has(t.id)) return true;
  const also = ALSO_SEEN_WITH[t.id];
  return !!also && !hidden.has(also);
}

/** Where to send someone whose screen is off: the first one they see, in
 *  the order the menu reads; null when every one is off. */
export function firstVisiblePath(hidden: ReadonlySet<string>): string | null {
  const order = ["tracker", TRACKER_LV_TAB, "dashboard", "material", "closeout", "consumables", "handover", "analytics", "shifts", "chat"];
  // a right with no screen of its own is never a place to land
  const pick = [...order.map((id) => TABS.find((t) => t.id === id)!), ...TABS].find((t) => !hidden.has(t.id) && t.paths.length > 0);
  if (!pick) return null;
  if (pick.line) return hrefWithLine(pick.paths[0], pick.line);
  // a route the other line has a screen of its own on, switched off for
  // them: the address names this screen's line, or it would open on the
  // person's own line — the one switched off — and send them round again
  const other = TABS.find((t) => t.line && hidden.has(t.id) && t.paths.includes(pick.paths[0]));
  const own = other && PRODUCT_LINES.find((l) => l !== other.line);
  return own ? hrefWithLine(pick.paths[0], own) : pick.paths[0];
}
