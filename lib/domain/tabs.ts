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
   *  under it. None for a right with no screen of its own (the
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
 *  `?line=LV`), switched on and off apart from the transformers', and so is
 *  its Close-out column. The panels keep no 🧱 and no Delivered column. */
export const TRACKER_LV_TAB = "tracker.lv";
export const TRACKER_LV_CLOSEOUT_TAB = "tracker.lv-closeout-col";

/** Which of a line's Plan Tracker parts someone sees — each line by its own
 *  switches (the transformers' when no line is given). */
export function trackerPartsSeen(hidden: ReadonlySet<string>, line: ProductLine = "TR"): { closeout: boolean; delivered: boolean; material: boolean } {
  // the panels' sheet has no Delivered column: their delivered is no part to switch off (the 3D Floor still reads it)
  if (line === "LV") return { closeout: !hidden.has(TRACKER_LV_CLOSEOUT_TAB), delivered: true, material: false };
  return { closeout: !hidden.has(TRACKER_CLOSEOUT_TAB), delivered: !hidden.has(TRACKER_DELIVERED_TAB), material: !hidden.has(TRACKER_MATERIAL_TAB) };
}


export const TABS: TabDef[] = [
  { id: "worklist.cut", label: "Fabrication worklist", paths: ["/worklist/cut"] },
  { id: "worklist.welding", label: "Welding worklist", paths: ["/worklist/welding"] },
  { id: "worklist.shotblast", label: "Shot Blast worklist", paths: ["/worklist/shotblast"] },
  { id: "worklist.painting", label: "Painting worklist", paths: ["/worklist/painting"] },
  { id: "worklist.delivered", label: "Delivered (transformers)", paths: ["/worklist/delivered"] },
  // the panels' painting is the same route as the transformers', on ?line=LV
  { id: "worklist.lv-painting", label: "LV Painting worklist", paths: ["/worklist/painting"], line: "LV" },
  { id: "worklist.punching", label: "LV Punching worklist", paths: ["/worklist/punching"] },
  { id: "worklist.bending", label: "LV Bending worklist", paths: ["/worklist/bending"] },
  // the Floor's own view of both lines: the finished pieces standing in each bay, drawn in 3D
  { id: "floor3d", label: "3D Floor", paths: ["/floor"] },

  { id: "material", label: "Material", paths: ["/material"] },
  { id: "closeout", label: "Closing (Plan Tracker) and its dashboard", paths: ["/closeout", "/dashboards/closeout"] },
  { id: "shifts", label: "Shifts", paths: ["/shifts"] },
  // the recording log (H4): every paper, production row and attendance row, fix / void
  { id: "log", label: "Log", paths: ["/log"] },

  // the id stays "tracker": the transformers' sheets (monthly and weekly), and the route when the address names no line
  { id: "tracker", label: "Plan Tracker — Transformers", paths: ["/tracker"] },
  // parts of the transformers' sheets, each switched off on its own (trackerPartsSeen) — no screen of their own
  { id: TRACKER_CLOSEOUT_TAB, label: "Plan Tracker — the Closed column", paths: [] },
  { id: TRACKER_DELIVERED_TAB, label: "Plan Tracker — the Delivered column", paths: [] },
  { id: TRACKER_MATERIAL_TAB, label: "Plan Tracker — the 🧱 material and its filter", paths: [] },
  // the panels' Plan Tracker is the same route on ?line=LV — a screen of its own, with its own two columns
  { id: TRACKER_LV_TAB, label: "Plan Tracker — LV Panels", paths: ["/tracker"], line: "LV" },
  { id: TRACKER_LV_CLOSEOUT_TAB, label: "LV Plan Tracker — the Closed column", paths: [] },
  // the Dashboard (the engine's figures; the id stays for the rights already given). "/report" and "/report/<view>"
  // are old addresses the app sends on (next.config.ts), kept here so an old bookmark checks the same right
  { id: "report.production", label: "Dashboard", paths: ["/dashboard", "/report"] },
  { id: "handover", label: "Daily log", paths: ["/handover"] },
  // the management's daily production report (spec #130), a view of the Daily log page
  { id: "report.daily", label: "Daily production report", paths: ["/dashboards/daily"] },

  { id: "orders", label: "Orders Registry", paths: ["/orders", "/import"] },
  { id: "history", label: "Change history", paths: ["/admin/history"] },
  { id: "workers", label: "Production workers", paths: ["/admin/workers"] },
  { id: "plant", label: "Plant setup", paths: ["/admin/plant"] },
  // the cutting-plan app, opened under this app's address (lib/domain/planning.ts)
  { id: "planning", label: "Planning", paths: ["/planning", "/planner"] },
  // the accepted plan on the machines: day × machine × order × part, ticked as it is cut (lib/domain/cutPlan.ts)
  { id: "cutplan", label: "Machine plan", paths: ["/cutplan"] },
  // what each stage can make a day, the bottleneck, and open orders loaded before promising (lib/domain/capacity.ts)
  { id: "capacity", label: "Capacity", paths: ["/capacity"] },
];

/** Tabs that open only with a key of their own as well (lib/domain/permissions.ts):
 *  to whom lacks the key the tab is hidden, wherever the hidden screens are read
 *  (hiddenTabsOf). */
export const TAB_KEYS: Readonly<Record<string, string>> = {
  // the planner builds and accepts the cutting plans: shown only to whom is ticked for it
  planning: "planning.use",
  // every order of both lines, downloadable: shown only to whom is ticked for it
  "report.daily": "reports.daily",
};

/** The screens hidden from someone: those switched off for them, and the keyed
 *  tabs whose key they lack. */
export function hiddenWithKeys(stored: string | null | undefined, holds: (key: string) => boolean): Set<string> {
  const hidden = parseHiddenTabs(stored);
  for (const [tab, key] of Object.entries(TAB_KEYS)) if (!holds(key)) hidden.add(tab);
  return hidden;
}

/** The Floor pages left out of the menus — none: every department's page,
 *  the panels' Punching with them, records its department. */
export const UNLISTED_FLOOR_PAGES: ReadonlySet<string> = new Set();

const TAB_IDS = new Set(TABS.map((t) => t.id));

/** The hidden tab ids out of the stored CSV — unknown ids dropped. */
export function parseHiddenTabs(csv: string | null | undefined): Set<string> {
  return new Set((csv ?? "").split(",").map((s) => s.trim()).filter((s) => TAB_IDS.has(s)));
}

export function serializeHiddenTabs(ids: Iterable<string>): string {
  return [...new Set(ids)].filter((s) => TAB_IDS.has(s)).sort().join(",");
}

/** A new account's screens: every one closed (Beda 10-12: the owner opens what each person needs; audit LIVE-4).
 *  Accounts made before keep what they had. */
export const NEW_ACCOUNT_HIDDEN_TABS = (): string => serializeHiddenTabs(TABS.map((t) => t.id));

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

export function canSeePath(hidden: ReadonlySet<string>, pathname: string, line?: ProductLine | null): boolean {
  const t = tabForPath(pathname, line);
  return !t || !hidden.has(t.id);
}

/** The pages outside the catalog that still have an owner of their own (the owner, an admin, a key, the assistant). */
const OTHER_SCREENS: readonly [string, string][] = [
  ["/admin/users", "Users & Permissions"],
  ["/admin/ai", "AI assistant settings"],
  ["/admin", "Admin"],
  ["/ai", "AI assistant"],
  ["/inbox", "Inbox"],
];

/** A screen's name for the "No access" page: the catalog's, else the page's own; null for an address that is no
 *  path of this app (the page then names none). */
export function screenLabel(pathname: string): string | null {
  if (!/^\/(?![/\\])/.test(pathname) || pathname.length > 200) return null;
  const tab = tabForPath(pathname);
  if (tab) return tab.label;
  return OTHER_SCREENS.find(([p]) => covers(p, pathname.split(/[?#]/)[0]))?.[1] ?? null;
}

/** The "No access" page for a screen (`from` = the path asked for). */
export const noAccessHref = (pathname: string): string => `/no-access?from=${encodeURIComponent(pathname.split(/[?#]/)[0].slice(0, 200))}`;

/** Where to send someone whose screen is off: the first one they see, in
 *  the order the menu reads; null when every one is off. */
export function firstVisiblePath(hidden: ReadonlySet<string>): string | null {
  // the Plan Tracker first, as the app always opened (Beda 09-12 15:29: the old app's screens and way back)
  const order = ["tracker", TRACKER_LV_TAB, "material", "closeout", "handover", "shifts"];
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
