// The app's one menu (ADR 0130, 0140): six pages in the menu at the side (ADR 0139; a phone's bottom bar), and Setup behind one button. A page's
// other faces (the weekly plan, the delay notes, the attendance, the closing log…) open from the page itself; the
// search (Ctrl+K) offers every one of them by name. Pure: what an account is offered and which page an address is of.
// The shell (components/AppNav) draws it.

import { PRODUCT_LINES, hrefWithLine } from "./lines";
import type { SearchPage } from "./globalSearch";
import { LIB_TABLES, groupOf, libTable } from "./planLibrary";

/** An icon by name: the shell draws it (components/NavBits NAV_ICON). */
export type NavIcon =
  | "today" | "dashboard" | "orders" | "records" | "handover" | "report"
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
  /** Orders with painted components to give to Area 2 (the new pages). */
  toGive?: number;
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
/** Factory settings opens on its first table. */
const FIRST_SETTING = LIB_TABLES.find((s) => groupOf(s) === "settings")!.id;

/** The menu this account is offered, with what the address on screen lights. */
export function appNav(a: NavAccess, at: NavLocation): AppNav {
  const under = (...bases: string[]) => bases.some((b) => at.pathname === b || at.pathname.startsWith(`${b}/`));
  const only = (p: Omit<NavPage, "on" | "allLines"> & { on: boolean; allLines?: boolean; open: boolean }): NavPage[] => {
    const { open, allLines = true, ...rest } = p;
    return open ? [{ ...rest, allLines }] : [];
  };
  // each line's Orders is a screen of its own: with this line's off, the link opens another's
  const orders = a.canSee("/orders") ? "/orders" : PRODUCT_LINES.map((l) => hrefWithLine("/orders", l)).find(a.canSee) ?? null;

  // Records' attendance and stops are a right of their own: with the papers off, the page opens on them
  const floor = a.canSee("/shifts"), papers = a.canSee("/records");

  const pages = [
    ...only({ id: "today", href: "/today", label: "Today", icon: "today", title: "The day's steps, where the work is waiting, the late orders and the shift", open: a.canSee("/today"), on: under("/today") }),
    ...only({ id: "dashboard", href: "/dashboard", label: "Dashboard", icon: "dashboard", title: "Whether each month plan will finish, and the stations, departments and machines that hold it", open: a.canSee("/dashboard"), on: under("/dashboard") }),
    ...only({ id: "orders", href: orders ?? "/orders", label: "Orders", icon: "orders", title: "Every open order by the station it waits at; the weekly plan, the BoMs and the delay notes", open: orders !== null, on: under("/orders", "/trace"), allLines: false }),
    ...only({ id: "records", href: papers ? "/records" : "/records?view=attendance", label: "Records", icon: "records", title: "The papers of the day, their rows and what needs a look; the attendance and the machine stops", open: papers || floor, on: under("/records") }),
    ...only({ id: "handover", href: "/handover", label: "Handover", icon: "handover", title: "From painted, to Area 2, to closed on the ERP", open: a.canSee("/handover"), on: under("/handover") }),
    ...only({ id: "report", href: "/reports", label: "Report", icon: "report", title: "What to check before the report goes out, and the report as Excel opens it", open: a.canSee("/reports"), on: under("/reports") }),
  ];

  const table = new URLSearchParams(at.search ?? "").get("table") ?? "", spec = libTable(table);
  const group = table === "hours" ? "settings" : spec ? groupOf(spec) : "maps";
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
    ...pages.map((p) => ({ href: p.href, label: p.label, group: "Pages", ...(p.id === "dashboard" ? { also: "Month plan pace departments machines" } : p.id === "orders" ? { also: "Plan Tracker" } : p.id === "records" ? { also: "Log" } : p.id === "report" ? { also: "Reports" } : {}) })),
    ...face("/orders?line=TR&view=week", "Weekly plan", "Orders Plan Tracker"),
    ...face("/orders?view=delays", "Delay notes", "Orders late MOs Log Delays"),
    ...face("/orders?view=order&by=bom", "Active BoMs", "Orders Trace"),
    ...face("/records?view=attendance", "Attendance", "Records Log Shifts", floor),
    ...face("/records?view=stops", "Machine stops", "Records Log Shifts downtime", floor),
    ...face("/handover?step=mtr", "MTR deliveries", "Handover Log"),
    ...face("/handover?step=logged", "Closing", "Handover logged ERP number"),
    ...face("/handover?step=closed", "Closed on the ERP", "Handover Closed dashboard"),
    ...face("/reports/checks", "Data quality", "Report checks Log"),
    ...setup.map((p) => ({ href: p.href, label: p.label, group: "Setup" })),
  ];
  return { pages, setup, search };
}

/** The day's round, page after page in the order of the work. */
export const DAY_ROUND: readonly { page: string; label: string; href: string }[] = [
  { page: "today", label: "Decide first", href: "/today" },
  { page: "records", label: "Papers", href: "/records?view=papers" },
  { page: "records", label: "Rows to look at", href: "/records" },
  { page: "handover", label: "Handover", href: "/handover" },
  { page: "report", label: "Report", href: "/reports" },
];

/** A phone's bar holds five: the pages looked at first, and the rest behind More (ADR 0140). */
export const PHONE_BAR: readonly string[] = ["today", "dashboard", "orders", "report"];
export const MORE = "/more";

/** The page the address on screen is of; null off the menu. */
export const navHere = (nav: AppNav): NavPage | null => [...nav.pages, ...nav.setup].find((p) => p.on) ?? null;
