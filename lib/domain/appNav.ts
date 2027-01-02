// The app's one menu (ADR 0130): four pages in the menu at the side (ADR 0140; a phone's bottom bar), and Setup behind one button. A page's
// other faces (the weekly plan, the delay notes, the attendance, the closing log…) open from the page itself; the
// search (Ctrl+K) offers every one of them by name. Pure: what an account is offered and which page an address is of.
// The shell (components/AppNav) draws it.

import { PRODUCT_LINES, hrefWithLine } from "./lines";
import { handoverHref, ordersNowHref } from "./links";
import type { SearchPage } from "./globalSearch";
import { FIRST_SETTING, groupOfTable } from "./libGroups";

/** An icon by name: the shell draws it (components/NavBits NAV_ICON). */
export type NavIcon =
  | "today" | "orders" | "plans" | "report"
  | "log" | "attendance" | "stops"
  | "library" | "database" | "forms" | "users" | "history";

/** The counts beside the pages' names, of the day on screen; none until they are read. */
export interface NavCounts {
  /** Late orders of the three lines. */
  late?: number;
  /** Papers of the day not in yet. */
  missing?: number;
  /** Lines on the MTR not on the closing log. */
  toLog?: number;
}

export interface NavPage {
  id: string; href: string; label: string; icon: NavIcon; on: boolean;
  title: string;
  /** It shows every line at once: a link to it carries no line. */
  allLines: boolean;
}
export interface AppNav { pages: NavPage[]; setup: NavPage[]; search: SearchPage[] }

/** What the account may open. `canSee` is the screens ticked for it (Users); a page guards itself on the server
 *  whatever this says. */
export interface NavAccess {
  canSee: (href: string) => boolean;
  isAdmin: boolean;
  isOwner: boolean;
}

/** The address on screen: its path and its query (Setup's tables are one page's ?table=). */
export interface NavLocation { pathname: string; search?: string | null }

const LIBRARY = "/admin/library";

/** The menu this account is offered, with what the address on screen lights. */
export function appNav(a: NavAccess, at: NavLocation): AppNav {
  const under = (...bases: string[]) => bases.some((b) => at.pathname === b || at.pathname.startsWith(`${b}/`));
  const only = (p: Omit<NavPage, "on" | "allLines"> & { on: boolean; allLines?: boolean; open: boolean }): NavPage[] => {
    const { open, allLines = true, ...rest } = p;
    return open ? [{ ...rest, allLines }] : [];
  };
  // each line's Orders is a right of its own: with one of them the page opens, on the lines seen; with the handover's alone, on its lists
  const orders = a.canSee("/orders") ? "/orders" : PRODUCT_LINES.map((l) => hrefWithLine("/orders", l)).find(a.canSee) ?? null;

  // Today holds the day's rows, and its attendance and stops, each a right of its own (#1326): it opens on the first held
  const floor = a.canSee("/shifts"), papers = a.canSee("/records");

  const pages = [
    ...only({ id: "today", href: a.canSee("/today") ? "/today" : papers ? "/records" : "/records?view=attendance", label: "Today", icon: "today", title: "How each line stands against its target and what to do now; the machines, and what was recorded", open: a.canSee("/today") || papers || floor, on: under("/today", "/records") }),
    ...only({ id: "orders", href: orders ? "/orders" : handoverHref(), label: "Orders", icon: "orders", title: "Which orders to push and who to call; what Area 2 has to take, the closing and the delay notes", open: orders !== null || a.canSee("/handover"), on: under("/orders", "/trace") }),
    ...only({ id: "plans", href: "/plans", label: "Plans", icon: "plans", title: "Each month plan with its orders and how far they have got, will the month finish, what changed in the plans, the week", open: orders !== null, on: under("/plans") }),
    ...only({ id: "report", href: "/reports", label: "Report", icon: "report", title: "What to check before the report goes out, and the report as Excel opens it", open: a.canSee("/reports"), on: under("/reports") }),
  ];

  const table = new URLSearchParams(at.search ?? "").get("table") ?? "";
  const group = table === "hours" || table === "assistant" ? "settings" : groupOfTable(table) ?? "maps";
  const inLibrary = under(LIBRARY), seesLibrary = a.canSee(LIBRARY);
  const setup = [
    ...only({ id: "maps", href: LIBRARY, label: "Parts maps", icon: "library", title: "Each BoM's parts, and the gaps in them", open: seesLibrary, on: inLibrary && group !== "settings" && group !== "forms" }),
    ...only({ id: "settings", href: `${LIBRARY}?table=${FIRST_SETTING}`, label: "Factory settings", icon: "database", title: "What the figures read: departments, machines, shift hours, targets, components, routing", open: seesLibrary, on: inLibrary && group === "settings" }),
    ...only({ id: "forms", href: `${LIBRARY}?table=forms`, label: "Forms", icon: "forms", title: "The printed daily papers and what every code on them counts as", open: seesLibrary, on: inLibrary && group === "forms" }),
    ...only({ id: "users", href: "/admin/users", label: "Users", icon: "users", title: "Accounts, passwords, API tokens and what each can edit", open: a.isOwner, on: under("/admin/users") }),
    ...only({ id: "history", href: "/admin/history", label: "Change history", icon: "history", title: "Who changed what and when, and deleted rows put back", open: a.canSee("/admin/history") && a.isAdmin, on: under("/admin/history") }),
  ];

  // the pages' other faces, by the names people look for
  const face = (href: string, label: string, also: string, open = a.canSee(href)): SearchPage[] => (open ? [{ href, label, also, group: "Pages" }] : []);
  const search: SearchPage[] = [
    ...pages.map((p) => ({ href: p.href, label: p.label, group: "Pages", ...(p.id === "orders" ? { also: "Plan Tracker" } : p.id === "report" ? { also: "Reports" } : {}) })),
    ...face("/plans?view=week", "Weekly plan", "Plans Plan Tracker", a.canSee(hrefWithLine("/plans", "TR"))),
    ...face("/plans?view=month", "Will the month finish", "Plans pace queue stations map", orders !== null),
    ...face("/plans?view=all", "Every plan", "Plans months added cancelled", orders !== null),
    ...face("/plans?view=compare", "Compare with a list", "Plans", orders !== null),
    ...face(ordersNowHref("now"), "Working now", "Orders in work today", orders !== null),
    ...face(ordersNowHref("finished"), "Finished orders", "Orders done completed handed over", orders !== null),
    ...face(ordersNowHref("asked"), "Asked for", "Orders requests departments needed by", orders !== null),
    ...face("/orders?view=delays", "Delay notes", "Orders late MOs Log Delays"),
    ...face("/orders?view=order&by=bom", "Active BoMs", "Orders Trace"),
    ...face("/records?view=rows", "All rows", "Records Log Today papers", papers),
    ...face("/records?view=look", "Rows to answer", "Records Log needs a look", papers),
    ...face("/today?view=machines", "Machines", "Today usual day papers not in", a.canSee("/today")),
    ...face("/today?view=outside", "Outside the orders", "Today Records extra work rework repair", papers),
    ...face("/records?view=attendance", "Attendance", "Records Log Shifts", floor),
    ...face("/records?view=stops", "Machine stops", "Records Log Shifts downtime", floor),
    ...face(handoverHref(), "Handover", "Orders painted Area 2", a.canSee("/handover")),
    ...face(handoverHref("mtr"), "MTR deliveries", "Handover Log", a.canSee("/handover")),
    ...face(handoverHref("logged"), "Closing", "Handover logged ERP number", a.canSee("/handover")),
    ...face(handoverHref("closed"), "Closed on the ERP", "Handover Closed dashboard", a.canSee("/handover")),
    ...face("/reports/checks", "Data quality", "Report checks Log"),
    ...setup.map((p) => ({ href: p.href, label: p.label, group: "Setup" })),
  ];
  return { pages, setup, search };
}

/** The page the address on screen is of; null off the menu. */
export const navHere = (nav: AppNav): NavPage | null => [...nav.pages, ...nav.setup].find((p) => p.on) ?? null;
