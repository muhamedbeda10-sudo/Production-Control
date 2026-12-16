// The app's one menu (spec #103, Beda 3 Dec 2026): three levels, the same on a
// phone and a laptop. Its sections: Tracking, then Setup (ADR 0078; Planning left
// 15-12 with its Orders and Capacity screens: orders and plans come in through the API).
//   SECTION  the sidebar and the phone's bottom bar — a question of the plant
//   PAGE     the name in the top bar; pressing it lists the section's pages
//   VIEW     a switch after the name — the screens that are one page's faces
// A view is a route of its own, as it always was: this only groups them, so
// every address and every guard stays. Pure: what an account is offered, and
// which section, page and view an address is. The shell (components/AppNav)
// draws it — the sidebar, the drawer, the bottom bar, the top bar, the search.

import { PRODUCT_LINES, hrefWithLine, type ProductLine } from "./lines";
import type { SearchPage } from "./globalSearch";
import { LIB_TABLES, groupOf, libTable } from "./planLibrary";

/** An icon by name: the shell draws it (components/NavBits NAV_ICON). */
export type NavIcon =
  | "dashboard"
  | "tracking" | "tracker" | "closing" | "closed" | "trace" | "log" | "mtr" | "quality" | "management"
  | "attendance" | "stops" | "requests" | "delays"
  | "admin" | "library" | "database" | "users" | "history";

export type SectionId = "tracking" | "setup";

/** One face of a page — a screen of its own, picked in the top bar after the page's name. */
export interface NavView {
  href: string;
  /** Its name in the switch, short: the page's name is beside it. */
  label: string;
  /** Its name where it stands alone (the search, a page left with this one view). */
  full: string;
  icon: NavIcon;
  on: boolean;
  /** The heading it is listed under in a picker — a department's line. */
  group?: string;
  title?: string;
}

export interface NavPage {
  id: string;
  /** Where it opens: its own screen, or the first view the account sees. */
  href: string;
  label: string;
  icon: NavIcon;
  on: boolean;
  /** The page its section opens on (the sidebar, a tap on the bottom bar's tab). */
  main?: boolean;
  /** Two or more, or none: a page left with one view is that view. */
  views: NavView[];
  title?: string;
  /** What the search lists for it, where that is more than the page and its views. */
  search?: SearchPage[];
  /** It shows every line at once: a link to it carries no line (the Dashboard). */
  allLines?: boolean;
}

export interface NavSection {
  id: SectionId;
  label: string;
  icon: NavIcon;
  on: boolean;
  pages: NavPage[];
}

/** What the account may open. `canSee` is the screens ticked for it (Users &
 *  Permissions); a page guards itself on the server whatever this says. */
export interface NavAccess {
  canSee: (href: string) => boolean;
  isAdmin: boolean;
  isOwner: boolean;
  perms: readonly string[];
}

/** The address on screen: its path, its query (the Shifts page's view is its ?view=) and the line. */
export interface NavLocation {
  pathname: string;
  search?: string | null;
  line: ProductLine;
}

/** The Planning library (Setup): the BoM tables and the factory settings the engine reads, and the parts maps. */
const PLAN_LIBRARY_PAGE = "/admin/library";
/** Factory settings opens on its first table. */
const FIRST_SETTING = LIB_TABLES.find((s) => groupOf(s) === "settings")!.id;

/** A screen of a menu entry that holds two: the entry is one line of the menu, and the screens switch between them
 *  on the screen itself (components/ViewTabs). Each keeps its own address (Beda 15-12). */
export interface EntryFace {
  href: string;
  /** Its name on the switch. */
  label: string;
  /** Its name where it stands alone (the search). */
  full: string;
  icon: NavIcon;
  title: string;
}

/** The menu entries' screens: the Log (what was recorded; Machine output left it 16-12, #910: the Recorded rows hold it) and Closing's two. */
export const ENTRY_FACES = {
  log: [
    { href: "/log", label: "Recorded", full: "Log", icon: "log", title: "Everything recorded, day by day: the papers, the production, the attendance" },
  ],
  closing: [
    { href: "/closeout", label: "Waiting", full: "Closing", icon: "closing", title: "What still waits to be closed on the ERP (Odoo)" },
    { href: "/dashboards/closeout", label: "Closed", full: "Closed dashboard", icon: "closed", title: "What was closed on the ERP, day by day per product" },
  ],
} as const satisfies Record<string, readonly EntryFace[]>;

type ViewDraft = NavView & { open: boolean };
type PageDraft = Omit<NavPage, "views" | "href" | "on"> & { href?: string; on?: boolean; open?: boolean; views?: ViewDraft[]; mainView?: string };

/** A page from what the account may open of it: gone with nothing left, the
 *  one view left under that view's own name, else the page and its views.
 *  Lit on any of its views — or by its own word (`on`), on a screen of it
 *  that is not among them; a lone view lends its name only while that holds. */
function page(d: PageDraft): NavPage | null {
  const { views: drafts, open, mainView, ...rest } = d;
  if (!drafts) return open === false || !rest.href ? null : { ...rest, href: rest.href, on: !!rest.on, views: [] };
  const views: NavView[] = drafts.filter((v) => v.open);
  if (views.length === 0) return null;
  const on = !!rest.on || views.some((v) => v.on);
  const [only] = views;
  if (views.length === 1) return { ...rest, href: only.href, on, views: [], ...(only.on || !on ? { label: only.full, icon: only.icon, title: only.title ?? rest.title } : {}) };
  return { ...rest, href: (views.find((v) => v.href === mainView) ?? views[0]).href, on, views };
}

/** The menu this account is offered, with what the address on screen lights. */
export function appNav(a: NavAccess, at: NavLocation): NavSection[] {
  const under = (base: string) => at.pathname === base || at.pathname.startsWith(`${base}/`);
  const query = new URLSearchParams(at.search ?? "");

  // ---- Planning left the menu (Beda 15-12): the Orders Registry and Capacity are gone; the plan orders and the weekly
  // plan come in through the API's cards and are followed on the Plan Tracker (the cutting planner: ADR 0110)

  // ---- Tracking. The Plan Tracker is a screen per line on one route, each switched on and off apart:
  // with this line's off and the other's on, its link opens the other's. Trace is no menu entry (Beda 15-12): the Plan
  // Tracker's MO / BoM links open it, so it lights the Plan Tracker. Assembly readiness left the app: its statuses are the Plan Tracker's.
  const trackerTo = a.canSee("/tracker") ? "/tracker" : PRODUCT_LINES.map((l) => hrefWithLine("/tracker", l)).find(a.canSee) ?? null;
  const trackerPage = page({ id: "tracker", href: trackerTo ?? "/tracker", label: "Plan Tracker", icon: "tracker", title: "One row per order, every stage", open: trackerTo !== null, on: under("/tracker") || under("/trace"),
    search: trackerTo === null ? [] : [{ href: trackerTo, label: "Plan Tracker" }, ...(a.canSee("/trace") ? [{ href: "/trace", label: "Trace", also: "Plan Tracker active BoMs" }] : [])] });

  // ---- Log: one entry, its six views (Beda 15-12). Two of them hold two screens each, switched on the screen itself
  // (ENTRY_FACES): the Log (one, #910), and Closing (what waits for the ERP, what was closed). Attendance and
  // Machine stops are the Shifts page's two views, one route (?view=): between them the day, the section, the line stay.
  const sees = (faces: readonly EntryFace[]) => faces.filter((f) => a.canSee(f.href));
  const onMtr = under("/log/mtr"), onQuality = under("/log/quality"), onDelays = under("/log/delays");
  const onShifts = under("/shifts"), stops = query.get("view") === "downtime";
  const shiftsHref = (view: "attendance" | "downtime") => {
    const q = new URLSearchParams(onShifts ? query : undefined);
    // each view named in its link: the page keeps one memory per view, and a bare /shifts would reopen the last
    // one left (Machine stops) in place of the attendance (Beda 16-12, #963)
    q.set("view", view);
    return `/shifts?${q}`;
  };
  const faceView = (faces: readonly EntryFace[], on: boolean, v: Omit<ViewDraft, "href" | "open" | "on">): ViewDraft => {
    const seen = sees(faces);
    return { ...v, href: seen[0]?.href ?? faces[0].href, open: seen.length > 0, on };
  };
  const logPage = page({ id: "log", label: "Log", icon: "log", views: [
    faceView(ENTRY_FACES.log, under("/log") && !onMtr && !onQuality && !onDelays, { label: "Recorded", full: "Log", icon: "log", title: "Everything recorded, day by day: the papers, the production, each machine's rows" }),
    { href: shiftsHref("attendance"), label: "Attendance", full: "Daily attendance", icon: "attendance", title: "Who worked the day, on which shift, how long — the recorded days from its calendar icon", open: a.canSee("/shifts"), on: onShifts && !stops },
    { href: shiftsHref("downtime"), label: "Machine stops", full: "Machine stops", icon: "stops", title: "The day's machine stops and why", open: a.canSee("/shifts"), on: onShifts && stops },
    faceView(ENTRY_FACES.closing, ENTRY_FACES.closing.some((f) => under(f.href)), { label: "Closing", full: "Closing", icon: "closing", title: "What still waits to be closed on the ERP (Odoo), and what was closed" }),
    { href: "/log/mtr", label: "MTR", full: "MTR deliveries", icon: "mtr", title: "The MTR rows the hourly sync takes from the MTR sheet, and its runs", open: a.canSee("/log"), on: onMtr },
    { href: "/log/delays", label: "Delays", full: "Delays", icon: "delays", title: "Every delay noted: why, the day expected, and how late the MO ran", open: a.canSee("/log"), on: onDelays },
    { href: "/log/quality", label: "Data quality", full: "Data quality", icon: "quality", title: "What needs correcting in the records: each source's health, the issues and the engine's reconciliation", open: a.canSee("/log"), on: onQuality },
  ], search: [
    ...sees(ENTRY_FACES.log).map((f) => ({ href: f.href, label: f.full, also: `Log ${f.label}` })),
    ...(a.canSee("/shifts") ? [{ href: "/shifts?view=attendance", label: "Daily attendance", also: "Log Attendance Shifts" }, { href: "/shifts?view=downtime", label: "Machine stops", also: "Log Shifts downtime" }] : []),
    ...sees(ENTRY_FACES.closing).map((f) => ({ href: f.href, label: f.full, also: `Log Closing ${f.label}` })),
    ...(a.canSee("/log") ? [{ href: "/log/mtr", label: "MTR deliveries", also: "Log MTR" }, { href: "/log/delays", label: "Delays", also: "Log delay notes late MOs" }, { href: "/log/quality", label: "Data quality", also: "Log" }] : []),
  ] });

  // ---- Requests (#998): what management asks of Beda, each linked to the orders it names, with a draft reply
  const requestsPage = page({ id: "requests", href: "/requests", label: "Requests", icon: "requests", title: "What management asks of you: each request, its orders' state now and a draft reply", open: a.canSee("/requests"), on: under("/requests"), allLines: true });

  // Floor (the 3D floor and the eight department worklists) left the app (Beda 09-12 17:29): its addresses open the Plan Tracker

  // ---- Setup (was Administration): the plant and its people, Planning's data, the accounts, the change history.
  // A link with its own key follows the tick, admins included; one without is an admin page.
  const libAsked = query.get("table") ?? "", libSpec = libTable(libAsked);
  const onSettings = under(PLAN_LIBRARY_PAGE) && (libAsked === "hours" || (!!libSpec && groupOf(libSpec) === "settings"));
  const adminOpen = (href: string, perm?: string) => a.canSee(href) && (perm ? a.perms.includes(perm) : a.isAdmin);
  const adminPages = [
    // Plant setup left the app (Beda 15-12, #850, ADR 0114): the machines and the shift hours are Factory settings
    // two entries of one page (Beda 15-12, #865: no stacked tab rows): the parts maps + gaps, and the factory settings
    page({ id: "library", label: "Planning library", icon: "library", views: [
      { href: PLAN_LIBRARY_PAGE, label: "Planning library", full: "Planning library", icon: "library", title: "The parts maps and their gaps (ADR 0043)", open: a.canSee(PLAN_LIBRARY_PAGE), on: under(PLAN_LIBRARY_PAGE) && !onSettings },
      { href: `${PLAN_LIBRARY_PAGE}?table=${FIRST_SETTING}`, label: "Factory settings", full: "Factory settings", icon: "database", title: "What the engine reads: departments, machines, shift hours, targets, components, MTR items, routing (ADR 0083, ADR 0114)", open: a.canSee(PLAN_LIBRARY_PAGE), on: onSettings },
    ] }),
    page({ id: "users", label: "Users", icon: "users", views: [
      { href: "/admin/users", label: "Accounts", full: "Users & Permissions", icon: "users", title: "Accounts, passwords & what each can edit", open: a.isOwner, on: under("/admin/users") },
      // Feature flags left the app (ADR 0105, Beda 15-12)
    ] }),
    page({ id: "history", href: "/admin/history", label: "Change history", icon: "history", title: "Who changed what, and when — and deleted rows put back", open: adminOpen("/admin/history"), on: under("/admin/history") }),
  ];

  const section = (id: SectionId, label: string, icon: NavIcon, pages: (NavPage | null)[]): NavSection | null => {
    const open = pages.filter((p): p is NavPage => p !== null);
    return open.length ? { id, label, icon, on: open.some((p) => p.on), pages: open } : null;
  };
  // ---- Reports: Tracking's main page (Beda 15-12, ADR 0107; was the Dashboard): a tab per report, each a definition
  // kept as data and changed through the API; its Catalog (#953) a card per report: what it is for, who for, how used
  const onCatalog = under("/reports/catalog");
  const dashboardPage = page({ id: "dashboard", label: "Reports", icon: "dashboard", main: true, allLines: true, views: [
    { href: "/reports", label: "Reports", full: "Reports", icon: "dashboard", title: "The reports, one tab each: every figure opens its rows; each exports to Excel or PDF", open: a.canSee("/reports"), on: under("/reports") && !onCatalog },
    { href: "/reports/catalog", label: "Catalog", full: "Reports catalog", icon: "library", title: "Every report: what it is for, who it is for, followed on screen or sent as Excel", open: a.canSee("/reports"), on: onCatalog },
  ] });
  // the app's priority (Beda 12-12, #509; ADR 0078): track production (Planning left 15-12)
  return [
    section("tracking", "Tracking", "tracking", [dashboardPage, trackerPage, logPage, requestsPage]),
    section("setup", "Setup", "admin", adminPages),
  ].filter((s): s is NavSection => s !== null);
}

/** Where the address on screen is: its section, its page, and the view of it — null off the menu (the inbox). */
export type NavHere = { section: NavSection; page: NavPage; view: NavView | null } | null;
export function navHere(sections: readonly NavSection[]): NavHere {
  for (const section of sections) {
    const lit = section.pages.find((p) => p.on);
    if (lit) return { section, page: lit, view: lit.views.find((v) => v.on) ?? null };
  }
  return null;
}

/** What the search (Ctrl+K) offers: every page and every view under a name of
 *  its own, its section said beside it. */
export function navSearchPages(sections: readonly NavSection[]): SearchPage[] {
  return sections.flatMap((s) => s.pages.flatMap((p) => (
    p.search ?? (p.views.length ? p.views.map((v) => ({ href: v.href, label: v.full, also: `${p.label} ${v.label}` })) : [{ href: p.href, label: p.label }])
  ).map((f) => ({ ...f, group: s.label }))));
}
