// The app's one menu (spec #103, Beda 3 Dec 2026): three levels, the same on a
// phone and a laptop.
//   SECTION  the sidebar and the phone's bottom bar — a question of the plant
//   PAGE     the name in the top bar; pressing it lists the section's pages
//   VIEW     a switch after the name — the screens that are one page's faces
// A view is a route of its own, as it always was: this only groups them, so
// every address and every guard stays. Pure: what an account is offered, and
// which section, page and view an address is. The shell (components/AppNav)
// draws it — the sidebar, the drawer, the bottom bar, the top bar, the search.

import { LINE_LABEL, PRODUCT_LINES, hrefWithLine, type ProductLine } from "./lines";
import { PLANNER_PAGE, plannerHref, plannerSectionOf } from "./planning";
import { UNLISTED_FLOOR_PAGES } from "./tabs";
import type { SearchPage } from "./globalSearch";

/** An icon by name: the shell draws it (components/NavBits NAV_ICON). */
export type NavIcon =
  | "planning" | "orders" | "plans" | "newPlan" | "machinePlan"
  | "tracking" | "tracker" | "dailyLog" | "closing" | "closed" | "trace"
  | "floor" | "floor3d" | "laser" | "welding" | "shotblast" | "painting" | "delivered"
  | "material" | "shifts" | "attendance" | "stops"
  | "admin" | "plant" | "workers" | "library" | "database" | "users" | "ai" | "history";

export type SectionId = "planning" | "tracking" | "floor" | "material" | "shifts" | "admin";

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
  find?: SearchPage[];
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

/** The address on screen: its path, the planner's page in the frame (?p=),
 *  its whole query (a page whose views are one route's ?view= reads it) and the line. */
export interface NavLocation {
  pathname: string;
  p?: string | null;
  search?: string | null;
  line: ProductLine;
}

/** The Floor's departments, in the order a piece passes them, each line's
 *  apart. Painting is one route for both lines — the address's line says whose
 *  queue it shows — so every entry names its line in its link. */
const FLOOR_DEPTS: readonly { path: string; label: string; full: string; icon: NavIcon; perm: string; line: ProductLine }[] = [
  { path: "/worklist/cut", label: "Fabrication", full: "Fabrication Worklist", icon: "laser", perm: "cut.edit", line: "TR" },
  { path: "/worklist/welding", label: "Welding", full: "Welding Worklist", icon: "welding", perm: "welding.edit", line: "TR" },
  { path: "/worklist/shotblast", label: "Shot Blast", full: "Shot Blast Worklist", icon: "shotblast", perm: "tracker.shp", line: "TR" },
  { path: "/worklist/painting", label: "Painting", full: "Painting Worklist", icon: "painting", perm: "painting.edit", line: "TR" },
  { path: "/worklist/delivered", label: "Delivered", full: "Delivered", icon: "delivered", perm: "tracker.delivered", line: "TR" },
  { path: "/worklist/punching", label: "Punching", full: "LV Punching", icon: "laser", perm: "lv.punching", line: "LV" },
  { path: "/worklist/bending", label: "Bending", full: "LV Bending", icon: "laser", perm: "lv.bending", line: "LV" },
  { path: "/worklist/painting", label: "Painting", full: "LV Painting", icon: "painting", perm: "lv.painting", line: "LV" },
];

const LIBRARY = "/planning/library/";
const DATABASE = "/planning/database/";
const NEW_PLAN = "/planning/new/";

type ViewDraft = Omit<NavView, "on"> & { on: boolean; open: boolean };
type PageDraft = Omit<NavPage, "views" | "href" | "on"> & { href?: string; on?: boolean; open?: boolean; views?: ViewDraft[]; mainView?: string };

/** A page from what the account may open of it: gone with nothing left, the
 *  one view left under that view's own name, else the page and its views. */
function page(d: PageDraft): NavPage | null {
  const { views: drafts, open, mainView, ...rest } = d;
  if (!drafts) return open === false || !rest.href ? null : { ...rest, href: rest.href, on: !!rest.on, views: [] };
  const views: NavView[] = drafts.filter((v) => v.open).map((v) => ({ href: v.href, label: v.label, full: v.full, icon: v.icon, on: v.on, group: v.group, title: v.title }));
  if (views.length === 0) return null;
  const on = views.some((v) => v.on);
  if (views.length === 1) return { ...rest, href: views[0].href, label: views[0].full, icon: views[0].icon, title: views[0].title ?? rest.title, on, views: [] };
  return { ...rest, href: (views.find((v) => v.href === mainView) ?? views[0]).href, on, views };
}

/** The menu this account is offered, with what the address on screen lights. */
export function appNav(a: NavAccess, at: NavLocation): NavSection[] {
  const under = (base: string) => at.pathname === base || at.pathname.startsWith(`${base}/`);
  const planning = a.canSee(PLANNER_PAGE);
  const framed = under(PLANNER_PAGE) ? plannerSectionOf(at.p) : null;

  // ---- Planning: the plan's way — the week's plan imported, a plan built, the accepted one on the machines
  const planningPages = [
    page({ id: "orders", href: "/orders", label: "Orders", icon: "orders", title: "Master MO list and the plan import — monthly & weekly",
      open: a.isAdmin && a.canSee("/orders"), on: under("/orders") || under("/import"), find: [{ href: "/orders", label: "Orders Registry" }] }),
    page({ id: "plans", href: plannerHref("/planning/"), label: "Plans", icon: "plans", main: true, title: "Every cutting plan, and a new one",
      open: planning, on: framed !== null && framed !== LIBRARY && framed !== DATABASE,
      find: [{ href: plannerHref("/planning/"), label: "Plans" }, { href: plannerHref(NEW_PLAN), label: "New plan" }] }),
    page({ id: "cutplan", href: "/cutplan", label: "Machine plan", icon: "machinePlan", title: "The accepted plan on the machines, ticked as it is cut",
      open: a.canSee("/cutplan"), on: under("/cutplan") }),
  ];

  // ---- Tracking. The Plan Tracker is a screen per line on one route, each switched on and off apart:
  // with this line's off and the other's on, its link opens the other's.
  const trackerTo = a.canSee("/tracker") ? "/tracker" : PRODUCT_LINES.map((l) => hrefWithLine("/tracker", l)).find(a.canSee) ?? null;
  const trackingPages = [
    page({ id: "tracker", href: trackerTo ?? "/tracker", label: "Plan Tracker", icon: "tracker", title: "One row per order, every stage", open: trackerTo !== null, on: under("/tracker") }),
    page({ id: "handover", href: "/handover", label: "Daily log", icon: "dailyLog", title: "Every entry the floor recorded, as the tracker adds them up", open: a.canSee("/handover"), on: under("/handover") }),
    page({ id: "closing", label: "Closing", icon: "closing", views: [
      { href: "/closeout", label: "Waiting", full: "Closing", icon: "closing", title: "What still waits to be closed on the ERP (Odoo)", open: a.canSee("/closeout"), on: under("/closeout") },
      { href: "/dashboards/closeout", label: "Closed", full: "Closed dashboard", icon: "closed", title: "What was closed on the ERP, day by day per product", open: a.canSee("/dashboards/closeout"), on: under("/dashboards/closeout") },
    ] }),
    page({ id: "trace", href: "/trace", label: "Trace", icon: "trace", title: "An order or a code, stage by stage", open: a.canSee("/trace"), on: under("/trace") }),
  ];

  // ---- Floor: one page — the 3D floor, then each line's departments. Someone who records in exactly one
  // department (and does not see the 3D floor) gets Floor as that department.
  const deptHref = (d: (typeof FLOOR_DEPTS)[number]) => hrefWithLine(d.path, d.line);
  const depts = FLOOR_DEPTS.filter((d) => !UNLISTED_FLOOR_PAGES.has(d.path) && a.canSee(deptHref(d)));
  const edits = depts.filter((d) => a.perms.includes(d.perm));
  const floor3d = a.canSee("/floor");
  const single = floor3d ? null : depts.length === 1 ? depts[0] : !a.isAdmin && edits.length === 1 ? edits[0] : null;
  const deptView = (d: (typeof FLOOR_DEPTS)[number]): ViewDraft => ({
    href: deptHref(d), label: d.label, full: d.full, icon: d.icon, group: LINE_LABEL[d.line], open: true, on: under(d.path) && at.line === d.line,
  });
  const floorViews: ViewDraft[] = single ? [deptView(single)] : [
    { href: "/floor", label: "3D Floor", full: "3D Floor", icon: "floor3d", title: "The finished pieces standing in each bay", open: floor3d, on: under("/floor") },
    ...depts.map(deptView),
  ];
  const floorPage = page({
    id: "floor", label: "Floor", icon: "floor", views: floorViews, mainView: edits[0] ? deptHref(edits[0]) : undefined,
    // the search lists every department, also for someone the menu shows one
    find: [...(floor3d ? [{ href: "/floor", label: "3D Floor" }] : []), ...depts.map((d) => ({ href: deptHref(d), label: d.full }))],
  });
  // on a department of its own, the page is lit even where that view is not listed (an admin's other line)
  if (floorPage && (under("/worklist") || under("/floor"))) {
    // someone whose Floor is one department, on another's screen (opened from the search): the page is Floor again
    if (single && !floorPage.on) { floorPage.label = "Floor"; floorPage.icon = "floor"; }
    floorPage.on = true;
  }

  // ---- Material, Shifts: a page each; the Shifts page's two views are the day's attendance and its machine stops.
  const materialPage = page({ id: "material", href: "/material", label: "Material", icon: "material", title: "Every material entry — the units made of an order's part and the sheets and bars they took", open: a.canSee("/material"), on: under("/material") });
  // They are one route (?view=): between them the page's other choices — the day, the section, the line — stay.
  const query = new URLSearchParams(at.search ?? "");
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

  // ---- Administration: the plant and its people, Planning's data, the accounts, the change history.
  // A link with its own key follows the tick, admins included; one without is an admin page.
  const tool = (href: string, perm?: string) => a.canSee(href) && (perm ? a.perms.includes(perm) : a.isAdmin);
  const adminPages = [
    page({ id: "plant", label: "Plant", icon: "plant", views: [
      { href: "/admin/plant", label: "Machines", full: "Plant Setup", icon: "plant", title: "Places, work centres and machines — and who works each machine", open: tool("/admin/plant", "plant.manage"), on: under("/admin/plant") },
      { href: "/admin/workers", label: "Workers", full: "Production Workers", icon: "workers", title: "The shop-floor people of every department", open: tool("/admin/workers", "workers.manage"), on: under("/admin/workers") },
    ] }),
    page({ id: "library", label: "Planning library", icon: "library", views: [
      { href: plannerHref(LIBRARY), label: "Library", full: "Planning library", icon: "library", title: "The tables every plan is built from", open: planning, on: framed === LIBRARY },
      { href: plannerHref(DATABASE), label: "Database", full: "Planning database", icon: "database", title: "The library's database and its files, kept in step", open: planning, on: framed === DATABASE },
    ] }),
    page({ id: "users", label: "Users", icon: "users", views: [
      { href: "/admin/users", label: "Accounts", full: "Users & Permissions", icon: "users", title: "Accounts, passwords & what each can edit", open: a.isOwner, on: under("/admin/users") },
      { href: "/admin/ai", label: "AI assistant", full: "AI assistant settings", icon: "ai", title: "The Claude key, who may use it & monthly limits", open: a.isOwner, on: under("/admin/ai") },
    ] }),
    page({ id: "history", href: "/admin/history", label: "Change history", icon: "history", title: "Who changed what, and when — and deleted rows put back", open: tool("/admin/history"), on: under("/admin/history") }),
  ];

  const section = (id: SectionId, label: string, icon: NavIcon, pages: (NavPage | null)[]): NavSection | null => {
    const open = pages.filter((p): p is NavPage => p !== null);
    return open.length ? { id, label, icon, on: open.some((p) => p.on), pages: open } : null;
  };
  // the plant's day in the order it is read: the plan built, the plan tracked, the floor, what it used, who worked
  return [
    section("planning", "Planning", "planning", planningPages),
    section("tracking", "Tracking", "tracking", trackingPages),
    section("floor", "Floor", "floor", [floorPage]),
    section("material", "Material", "material", [materialPage]),
    section("shifts", "Shifts", "shifts", [shiftsPage]),
    section("admin", "Administration", "admin", adminPages),
  ].filter((s): s is NavSection => s !== null);
}

/** Where the address on screen is: its section, its page, and the view of it — null off the menu (the inbox, the assistant). */
export function navHere(sections: readonly NavSection[]): { section: NavSection; page: NavPage; view: NavView | null } | null {
  for (const section of sections) {
    const page = section.pages.find((p) => p.on);
    if (page) return { section, page, view: page.views.find((v) => v.on) ?? null };
  }
  return null;
}

/** The page a section opens on: its main one, else its first. */
export function sectionHref(s: NavSection): string {
  return (s.pages.find((p) => p.main) ?? s.pages[0]).href;
}

/** What the search (Ctrl+K) offers: every page and every view under a name of
 *  its own, its section said beside it. */
export function navSearchPages(sections: readonly NavSection[]): SearchPage[] {
  return sections.flatMap((s) => s.pages.flatMap((p) => (
    p.find ?? (p.views.length ? p.views.map((v) => ({ href: v.href, label: v.full })) : [{ href: p.href, label: p.label }])
  ).map((f) => ({ ...f, group: s.label }))));
}
