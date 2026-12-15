// The app's one menu (spec #103, Beda 3 Dec 2026): three levels, the same on a
// phone and a laptop. Its sections follow the app's two priorities (ADR 0078):
// Tracking, Planning, then Setup.
//   SECTION  the sidebar and the phone's bottom bar — a question of the plant
//   PAGE     the name in the top bar; pressing it lists the section's pages
//   VIEW     a switch after the name — the screens that are one page's faces
// A view is a route of its own, as it always was: this only groups them, so
// every address and every guard stays. Pure: what an account is offered, and
// which section, page and view an address is. The shell (components/AppNav)
// draws it — the sidebar, the drawer, the bottom bar, the top bar, the search.

import { PRODUCT_LINES, hrefWithLine, type ProductLine } from "./lines";
import { PLAN_LIBRARY_PAGE, PLANNER_PAGE, plannerHref } from "./planning";
import type { SearchPage } from "./globalSearch";

/** An icon by name: the shell draws it (components/NavBits NAV_ICON). */
export type NavIcon =
  | "dashboard" | "planning" | "orders" | "plans" | "machinePlan" | "capacity"
  | "tracking" | "tracker" | "closing" | "closed" | "trace" | "log" | "machineOutput" | "mtr" | "quality" | "management"
  | "shifts" | "attendance" | "stops"
  | "admin" | "plant" | "library" | "database" | "users" | "history";

export type SectionId = "tracking" | "planning" | "setup";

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

/** The address on screen: its path, its query (the planner's page in the
 *  frame is its ?p=, the Shifts page's view its ?view=) and the line. */
export interface NavLocation {
  pathname: string;
  search?: string | null;
  line: ProductLine;
}

const NEW_PLAN = "/planning/new/";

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

/** The menu entries that hold two screens: the Log (what was recorded, what each machine made) and Closing. */
export const ENTRY_FACES = {
  log: [
    { href: "/log", label: "Recorded", full: "Log", icon: "log", title: "Everything recorded, day by day: the papers, the production, the attendance" },
    { href: "/log/machines", label: "Machine output", full: "Machine output", icon: "machineOutput", title: "What each machine made over a period, part by part (Parts #)" },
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
  const planning = a.canSee(PLANNER_PAGE);
  const framed = under(PLANNER_PAGE);

  // ---- Planning: the plan's way — the week's plan imported, a plan built, the accepted one on the machines
  const planningPages = [
    page({ id: "orders", href: "/orders", label: "Orders", icon: "orders", title: "The plan orders (read only) and the weekly plan's import",
      open: a.isAdmin && a.canSee("/orders"), on: under("/orders"), search: [{ href: "/orders", label: "Orders Registry" }] }),
    page({ id: "plans", href: plannerHref("/planning/"), label: "Plans", icon: "plans", main: true, title: "Every cutting plan, and a new one",
      open: planning, on: framed,
      search: [{ href: plannerHref("/planning/"), label: "Plans" }, { href: plannerHref(NEW_PLAN), label: "New plan" },
        { href: plannerHref(`${NEW_PLAN}?method=manual`), label: "Manual plan" }, { href: plannerHref("/planning/free-nest/"), label: "Free nesting" }] }),
    page({ id: "cutplan", href: "/cutplan", label: "Machine plan", icon: "machinePlan", title: "The accepted plan on the machines, ticked as it is cut",
      open: a.canSee("/cutplan"), on: under("/cutplan") }),
    page({ id: "capacity", href: "/capacity", label: "Capacity", icon: "capacity", title: "What each stage can make a day, the bottleneck, and orders loaded before promising",
      open: a.canSee("/capacity"), on: under("/capacity") }),
  ];

  // ---- Tracking. The Plan Tracker is a screen per line on one route, each switched on and off apart:
  // with this line's off and the other's on, its link opens the other's. Trace is no menu entry (Beda 15-12): the Plan
  // Tracker's MO / BoM links open it, so it lights the Plan Tracker. Assembly readiness left the app: its statuses are the Plan Tracker's.
  const trackerTo = a.canSee("/tracker") ? "/tracker" : PRODUCT_LINES.map((l) => hrefWithLine("/tracker", l)).find(a.canSee) ?? null;
  const trackerPage = page({ id: "tracker", href: trackerTo ?? "/tracker", label: "Plan Tracker", icon: "tracker", title: "One row per order, every stage", open: trackerTo !== null, on: under("/tracker") || under("/trace"),
    search: trackerTo === null ? [] : [{ href: trackerTo, label: "Plan Tracker" }, ...(a.canSee("/trace") ? [{ href: "/trace", label: "Trace", also: "Plan Tracker active BoMs" }] : [])] });

  // ---- Log: one entry, its four views (Beda 15-12). Two of them hold two screens each, switched on the screen itself
  // (ENTRY_FACES): the Log with Machine output, and Closing (what waits for the ERP, what was closed).
  const sees = (faces: readonly EntryFace[]) => faces.filter((f) => a.canSee(f.href));
  const onMtr = under("/log/mtr"), onQuality = under("/log/quality");
  const faceView = (faces: readonly EntryFace[], on: boolean, v: Omit<ViewDraft, "href" | "open" | "on">): ViewDraft => {
    const seen = sees(faces);
    return { ...v, href: seen[0]?.href ?? faces[0].href, open: seen.length > 0, on };
  };
  const logPage = page({ id: "log", label: "Log", icon: "log", views: [
    faceView(ENTRY_FACES.log, under("/log") && !onMtr && !onQuality, { label: "Recorded", full: "Log", icon: "log", title: "Everything recorded, day by day: the papers, the production, the attendance — and what each machine made" }),
    faceView(ENTRY_FACES.closing, ENTRY_FACES.closing.some((f) => under(f.href)), { label: "Closing", full: "Closing", icon: "closing", title: "What still waits to be closed on the ERP (Odoo), and what was closed" }),
    { href: "/log/mtr", label: "MTR", full: "MTR deliveries", icon: "mtr", title: "The MTR rows the hourly sync takes from the MTR sheet, and its runs", open: a.canSee("/log"), on: onMtr },
    { href: "/log/quality", label: "Data quality", full: "Data quality", icon: "quality", title: "What needs correcting in the records: each source's health, the issues and the engine's reconciliation", open: a.canSee("/log"), on: onQuality },
  ], search: [
    ...sees(ENTRY_FACES.log).map((f) => ({ href: f.href, label: f.full, also: `Log ${f.label}` })),
    ...sees(ENTRY_FACES.closing).map((f) => ({ href: f.href, label: f.full, also: `Log Closing ${f.label}` })),
    ...(a.canSee("/log") ? [{ href: "/log/mtr", label: "MTR deliveries", also: "Log MTR" }, { href: "/log/quality", label: "Data quality", also: "Log" }] : []),
  ] });

  // Floor (the 3D floor and the eight department worklists) left the app (Beda 09-12 17:29): its addresses open the Plan Tracker

  // ---- Shifts: the page's two views are the day's attendance and its machine stops.
  // They are one route (?view=): between them the page's other choices — the day, the section, the line — stay.
  const onShifts = under("/shifts"), stops = query.get("view") === "downtime";
  const shiftsHref = (view?: string) => {
    const q = new URLSearchParams(onShifts ? query : undefined);
    if (view) q.set("view", view); else q.delete("view");
    return `/shifts${q.size ? `?${q}` : ""}`;
  };
  const shiftsPage = page({ id: "shifts", label: "Shifts", icon: "shifts", title: "Who worked the day, on which shift, how long — and the day's machine stops", views: [
    { href: shiftsHref(), label: "Attendance", full: "Daily attendance", icon: "attendance", title: "Who worked the day, on which shift, how long — the recorded days from its calendar icon", open: a.canSee("/shifts"), on: onShifts && !stops },
    { href: shiftsHref("downtime"), label: "Machine stops", full: "Machine stops", icon: "stops", title: "The day's machine stops and why", open: a.canSee("/shifts"), on: onShifts && stops },
  ] });

  // ---- Setup (was Administration): the plant and its people, Planning's data, the accounts, the change history.
  // A link with its own key follows the tick, admins included; one without is an admin page.
  const adminOpen = (href: string, perm?: string) => a.canSee(href) && (perm ? a.perms.includes(perm) : a.isAdmin);
  const adminPages = [
    page({ id: "plant", label: "Plant", icon: "plant", views: [
      { href: "/admin/plant", label: "Machines", full: "Plant Setup", icon: "plant", title: "Places, work centres and machines, and what a shift is worth", open: adminOpen("/admin/plant", "plant.manage"), on: under("/admin/plant") },
    ] }),
    page({ id: "library", label: "Planning library", icon: "library", views: [
      { href: PLAN_LIBRARY_PAGE, label: "Library", full: "Planning library", icon: "library", title: "The tables every plan is built from, and the parts maps (ADR 0043)", open: a.canSee(PLAN_LIBRARY_PAGE), on: under(PLAN_LIBRARY_PAGE) },
    ] }),
    page({ id: "users", label: "Users", icon: "users", views: [
      { href: "/admin/users", label: "Accounts", full: "Users & Permissions", icon: "users", title: "Accounts, passwords & what each can edit", open: a.isOwner, on: under("/admin/users") },
      // Feature flags left the menu (Beda 15-12): the owner's Claude switches one with the API's propose_feature_flag
    ] }),
    page({ id: "history", href: "/admin/history", label: "Change history", icon: "history", title: "Who changed what, and when — and deleted rows put back", open: adminOpen("/admin/history"), on: under("/admin/history") }),
  ];

  const section = (id: SectionId, label: string, icon: NavIcon, pages: (NavPage | null)[]): NavSection | null => {
    const open = pages.filter((p): p is NavPage => p !== null);
    return open.length ? { id, label, icon, on: open.some((p) => p.on), pages: open } : null;
  };
  // ---- Dashboard: Tracking's main page (Beda 09-12 17:23): the plant at a glance, one screen with the Management report
  // since #782 (the orders of the three lines, their delay notes; /dashboard/management opens it); the reports from it
  const dashboardPage = page({ id: "dashboard", href: "/dashboard", label: "Dashboard", icon: "dashboard", main: true, allLines: true,
    title: "The lines, the shift's production, the last 7 days, the KPIs and every MO with its delay note — every figure opens its rows; the reports",
    open: a.canSee("/dashboard"), on: under("/dashboard") });
  // the app's two priorities (Beda 12-12, #509; ADR 0078): track production, plan every line
  return [
    section("tracking", "Tracking", "tracking", [dashboardPage, trackerPage, logPage, shiftsPage]),
    section("planning", "Planning", "planning", planningPages),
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
