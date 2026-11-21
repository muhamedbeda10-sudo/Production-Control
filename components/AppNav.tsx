"use client";

import Link from "next/link";
import { BrandLogo } from "@/components/BrandLogo";
import { pageTone } from "@/lib/domain/pageTone";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import {
  Menu, X, LogOut, Search, Settings, LayoutDashboard, ClipboardList,
  Table2, BookOpenCheck, ListChecks,
  CalendarDays, Users, Timer, ClipboardCheck, Wrench,
  Sparkles, HardHat, SlidersHorizontal, History, Layers, Boxes, Clock, Factory, ChartColumnBig, PackageMinus, Bot, Rotate3d,
  ChevronRight, PanelLeftClose, PanelLeftOpen,
} from "lucide-react";
import { LaserCutterIcon, WeldingIcon, PowderCoatIcon, WeekPlanIcon } from "@/components/icons";
import { ThemeToggle } from "@/components/ThemeToggle";
import { InstallApp } from "@/components/InstallApp";
import { useCanSee } from "@/components/TabAccess";
import { InboxBell } from "@/components/InboxBell";
import { useAiPanel } from "@/components/AiPanel";
import { useInboxPanel } from "@/components/InboxPanel";
import { useGlobalSearch } from "@/components/GlobalSearch";
import type { SearchPage } from "@/lib/domain/globalSearch";
import { useActiveLine, useCarryLine } from "@/components/LineContext";
import { Avatar, UserMenu } from "@/components/UserMenu";
import { LINE_LABEL, PRODUCT_LINES, hrefWithLine, pinnedLine, type ProductLine } from "@/lib/domain/lines";
import { UNLISTED_FLOOR_PAGES } from "@/lib/domain/tabs";
import { signOut } from "@/lib/signOut";
import { trapTab } from "@/components/Modal";
import { toneAt } from "@/lib/domain/tones";
import { SIDE_KEY } from "@/components/themeInit";

type Item = {
  href: string;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  match?: string;
  /** Extra routes that light this tab — the views that live inside it. */
  also?: string[];
  /** The places the tab holds, offered in a panel when the pointer rests on it. */
  places?: Place[];
};
/** One place inside a tab — a screen of its own, or a view of one (`?view=`). */
type Place = { href: string; label: string; icon: Item["icon"]; title: string };

// The department worklists live under ONE "Floor" tab — clicking it opens
// them in a panel below it; picking one navigates and closes it again. Both
// lines' departments are listed: the transformers' (shot blast where it sits
// on the shop floor, between welding and painting), then the LV panels' three
// stages in the order a panel passes them. Painting is one route for both
// lines — the address's line says whose queue it shows — so every entry
// names its line in its link.
// The panels' first stage (Punching) is recorded on the Plan Tracker: its
// page has no lines and is left out of the menus (UNLISTED_FLOOR_PAGES).
// Every other department records on its page — Fabrication there and on the
// Plan Tracker alike.
type FloorDept = { path: string; label: string; drawerLabel: string; icon: Item["icon"]; perm: string; line: ProductLine };
const FLOOR_DEPTS: readonly FloorDept[] = [
  { path: "/worklist/cut", label: "Fabrication", drawerLabel: "Fabrication Worklist", icon: LaserCutterIcon, perm: "cut.edit", line: "TR" },
  { path: "/worklist/welding", label: "Welding", drawerLabel: "Welding Worklist", icon: WeldingIcon, perm: "welding.edit", line: "TR" },
  { path: "/worklist/shotblast", label: "Shot Blast", drawerLabel: "Shot Blast Worklist", icon: Sparkles, perm: "tracker.shp", line: "TR" },
  { path: "/worklist/painting", label: "Painting", drawerLabel: "Painting Worklist", icon: PowderCoatIcon, perm: "painting.edit", line: "TR" },
  { path: "/worklist/punching", label: "Punching", drawerLabel: "LV Punching", icon: LaserCutterIcon, perm: "lv.punching", line: "LV" },
  { path: "/worklist/bending", label: "Bending", drawerLabel: "LV Bending", icon: LaserCutterIcon, perm: "lv.bending", line: "LV" },
  { path: "/worklist/painting", label: "Painting", drawerLabel: "LV Painting", icon: PowderCoatIcon, perm: "lv.painting", line: "LV" },
];
const deptHref = (d: FloorDept) => hrefWithLine(d.path, d.line);
// The Floor's own place over both lines: the plant in 3D, each bay holding the
// pieces it has finished. It needs no machine planning — nor do the
// departments that record on their page — so the Floor tab stays with
// machine planning off.
const FLOOR_3D = { href: "/floor", label: "3D Floor", icon: Rotate3d, hint: "The finished pieces standing in each bay" };
const LINE_GROUPS = PRODUCT_LINES.map((line) => ({ line, label: LINE_LABEL[line] }));

// The tabs beside Floor. One tab per QUESTION, not per screen. Several hold more
// than one place: resting the pointer on the tab (or focusing it) opens a
// panel of its places, which is the only way between them — the pages carry
// no strip of their own. A place's own views stay behind the switch in its
// toolbar (components/ViewTabs.tsx).
//   Dashboards   → every dashboard, one place each: Dashboard (the
//                  home page), Closed (the Close-out log's dashboard)
//   Material     → the nesting sheets and the consumables the store hands out
//   Plan Tracker → the tracker, the daily log and the close-out log
const DASHBOARD_PLACES: Place[] = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard, title: "The dashboard — being rebuilt from scratch" },
  { href: "/dashboards/closeout", label: "Closed", icon: Boxes, title: "Closed quantities per product and the close-out time" },
];
const MATERIAL_PLACES: Place[] = [
  { href: "/material", label: "Material", icon: Layers, title: "Every material entry — the units made of an order's part and the sheets and bars they took" },
  { href: "/consumables", label: "Consumables", icon: PackageMinus, title: "The store's items — how much of each limit is used, and what went out" },
];
const TRACKER_PLACES: Place[] = [
  { href: "/tracker", label: "Plan Tracker", icon: Table2, title: "One row per order, every stage" },
  { href: "/handover", label: "Daily log", icon: BookOpenCheck, title: "Every entry the floor recorded, as the tracker adds them up — an admin corrects them here" },
  { href: "/closeout", label: "Closed log", icon: Boxes, title: "The daily close-out log on the ERP, kept by hand" },
];
// the Shifts page's views — one page, its panes kept mounted so a draft
// survives a switch; each is the page's ?view=, the day and line kept
const SHIFTS_PLACES: Place[] = [
  { href: "/shifts", label: "Daily attendance", icon: ClipboardCheck, title: "Who worked the day, on which shift, how long — the recorded days from its calendar icon" },
  { href: "/shifts?view=downtime", label: "Machine stops", icon: Wrench, title: "The day's machine stops and why" },
];
const pathOf = (href: string) => href.split("?")[0];
const viewOf = (href: string) => new URLSearchParams(href.split("?")[1] ?? "").get("view");
/** A tab of places: it lights on any of them. */
const placesTab = (href: string, label: string, icon: Item["icon"], places: Place[]): Item =>
  ({ href, label, icon, places, also: places.map((p) => p.href).filter((h) => h !== href) });

// The bar's order, left to right: Material · Shifts · Floor · Plan Tracker ·
// Dashboards. Floor is not an item of its own (its departments come from
// FLOOR_DEPTS), so the tabs on either side of it are two lists.
const BEFORE_FLOOR: Item[] = [
  // nesting is decided before a single sheet is cut. The consumables the
  // store hands out to the floor live in the same tab, on a screen of their own.
  placesTab("/material", "Material", Layers, MATERIAL_PLACES),
  // who worked today, how long, on what — the supervisors' page; its views are its places
  placesTab("/shifts", "Shifts", Clock, SHIFTS_PLACES),
];
const AFTER_FLOOR: Item[] = [
  placesTab("/tracker", "Plan Tracker", Table2, TRACKER_PLACES),
  // the home page; the tab lights on every dashboard
  placesTab("/", "Dashboards", LayoutDashboard, DASHBOARD_PLACES),
];


/** Every page the bar and the drawer link to, by path. */
const NAV_PATHS: readonly string[] = [...new Set([...MATERIAL_PLACES, ...TRACKER_PLACES, ...SHIFTS_PLACES, ...DASHBOARD_PLACES].map((p) => pathOf(p.href)))];

// The drawer has room for the views that ride inside a tab on desktop, so a
// phone reaches them in one tap instead of two.
const DRAWER_VIEWS: Item[] = [
  { href: "/dashboards/closeout", label: "Closed dashboard", icon: ChartColumnBig },
  { href: "/shifts?view=downtime", label: "Machine stops", icon: Wrench },
  { href: "/handover", label: "Daily log", icon: BookOpenCheck },
  { href: "/closeout", label: "Closed log", icon: Boxes },
  { href: "/consumables", label: "Consumables", icon: PackageMinus },
];

// `perm` opens an entry to a non-admin holding that permission — the rest of
// the list stays admin-only, exactly as it was.
const ADMIN: (Item & { desc: string; perm?: string })[] = [
  // the two plan imports: the registry with the monthly plan, and the
  // transformers' weekly delivery schedule — each its own entry, no page tabs
  { href: "/orders", label: "Orders Registry", desc: "Master MO list and the monthly plan import", icon: ClipboardList },
  { href: "/import", label: "Weekly plan import", desc: "The transformers' delivery schedule — the dates per MO", icon: WeekPlanIcon },
  { href: "/calendar", label: "Factory Calendar", desc: "Holidays & shutdown days off", icon: CalendarDays },
  { href: "/admin/settings", label: "Settings", desc: "Plant-wide switches", icon: SlidersHorizontal },
  { href: "/admin/history", label: "Change history", desc: "Who changed what, and when — and deleted rows put back", icon: History },
  { href: "/admin/workers", label: "Production Workers", desc: "The shop-floor people of every department — the shift log and the hand-outs", icon: HardHat, perm: "workers.manage" },
  { href: "/admin/machines", label: "Machines & Lines", desc: "Lasers, punches, presses, paint lines & shot-blast cabinets per department", icon: Factory, perm: "machines.manage" },
];

// After ADMIN in the tools menu (and the drawer): the admins' standard times,
// then — after a line — the owner's own two.
const STANDARD_TIMES = { href: "/admin/standard-times", label: "Standard Times & Capacity", desc: "Man-hours per KVA class, stage capacity & FG map", icon: Timer };
const OWNER_TOOLS = [
  { href: "/admin/users", label: "Users & Permissions", desc: "Accounts, passwords & what each can edit", icon: Users },
  { href: "/admin/ai", label: "AI assistant settings", desc: "The Claude key, who may use it & monthly limits", icon: Bot },
];

export interface NavUser {
  id: number;
  name: string;
  isAdmin: boolean;
  /** The app's owner — the only one who sees Users & Permissions. */
  isOwner?: boolean;
  perms: string[];
  /** Their own photo for the round button; none shows their initials. */
  avatarUrl?: string | null;
}

/** A row of a bar menu in the assistant's tiles' look: a tile in its own
 *  colour, its name, and what it holds under it — read out as the row's
 *  description, not as part of its name. */
function MenuRow({ href, label, hint, icon: Icon, active, tone, role, badge, className = "" }: { href: string; label: string; hint?: string; icon: Item["icon"]; active: boolean; tone: number; role?: "menuitem"; badge?: React.ReactNode; className?: string }) {
  const id = useId();
  return (
    <Link
      href={href}
      role={role}
      aria-current={active ? "page" : undefined}
      aria-labelledby={hint ? `${id}-l` : undefined}
      aria-describedby={hint ? `${id}-h` : undefined}
      className={`menu-row ${toneAt(tone)} ${active ? "menu-row-on" : ""} ${className}`}
    >
      <span className="tone-tile" aria-hidden><Icon size={16} /></span>
      {hint ? (
        <span className="menu-row-text">
          <span id={`${id}-l`}>{label}</span>
          <span id={`${id}-h`} className="menu-row-hint">{hint}</span>
        </span>
      ) : label}
      {badge}
    </Link>
  );
}

/** One link of the sidebar: a place inside a group, or a group of its own. */
type SideLink = { href: string; label: string; icon: Item["icon"]; title?: string; on: boolean; section?: string };
/** One entry of the sidebar: a question of the plant, and the places it holds. */
type SideGroupData = { id: string; label: string; icon: Item["icon"]; active: boolean; links: SideLink[] };

// The sidebar folded down to its icons (html[data-side="mini"], set before
// paint by SIDE_INIT_SCRIPT) — read off the page, so the server and the first
// paint agree and the toggle only flips the attribute.
function subscribeSide(cb: () => void) {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-side"] });
  return () => mo.disconnect();
}
const sideMini = () => document.documentElement.dataset.side === "mini";
const serverMini = () => false;
const slug = (id: string) => id.replace(/[^a-z0-9]/gi, "") || "home";

/** An entry of the sidebar. A group of one place is a plain link; a group of
 *  several opens its places under it (a disclosure). Folded down to the icons,
 *  the group's places come out beside it instead, in a panel (the flyout). */
function SideGroup({ g, open, mini, flyOpen, onToggle, onFly, onFlyLeave }: {
  g: SideGroupData; open: boolean; mini: boolean; flyOpen: boolean;
  onToggle: (id: string) => void;
  onFly: (id: string, el: HTMLElement, now?: boolean) => void;
  onFlyLeave: () => void;
}) {
  const Icon = g.icon;
  const single = g.links.length === 1 ? g.links[0] : null;
  if (single) {
    return (
      <li>
        <Link href={single.href} className={`side-item ${g.active ? "side-item-on" : ""}`} aria-current={single.on ? "page" : undefined} title={mini ? g.label : undefined}>
          <Icon size={18} className="side-icon" />
          <span className="side-text">{g.label}</span>
        </Link>
      </li>
    );
  }
  const subId = `side-sub-${slug(g.id)}`;
  return (
    <li
      data-nav-menu
      onMouseEnter={(e) => { if (mini) onFly(g.id, e.currentTarget); }}
      onMouseLeave={() => { if (mini) onFlyLeave(); }}
    >
      <button
        type="button"
        className={`side-item ${g.active ? "side-item-on" : ""}`}
        aria-expanded={mini ? flyOpen : open}
        aria-controls={mini ? `side-fly-${slug(g.id)}` : subId}
        title={mini ? g.label : undefined}
        onClick={(e) => (mini ? onFly(g.id, e.currentTarget.parentElement!, true) : onToggle(g.id))}
      >
        <Icon size={18} className="side-icon" />
        <span className="side-text">{g.label}</span>
        <ChevronRight size={14} className={`side-chev ${open ? "rotate-90" : ""}`} aria-hidden />
      </button>
      {open && !mini && (
        <ul id={subId} className="side-sub">
          {g.links.map((l, i) => {
            const head = l.section && l.section !== g.links[i - 1]?.section ? l.section : null;
            return (
              <li key={l.href}>
                {head && <p className="side-section" aria-hidden>{head}</p>}
                <Link href={l.href} className={`side-link ${l.on ? "side-link-on" : ""}`} aria-current={l.on ? "page" : undefined} title={l.title}>
                  {l.label}
                  {l.section && <span className="sr-only"> — {l.section}</span>}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}

export function AppNav({
  user,
  ai = false,
  inbox = { unread: 0, any: false },
}: {
  user: NavUser;
  /** The AI assistant is open to this person (lib/server/ai/access). */
  ai?: boolean;
  /** The inbox's unread count, and whether anything was ever sent to them. */
  inbox?: { unread: number; any: boolean };
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // the page's colour, by its area — the table heads, bars and headings follow it (app/globals.css, html[data-tone])
  const tone = pageTone(pathname);
  useEffect(() => { document.documentElement.dataset.tone = tone; }, [tone]);
  // on the assistant's own pages it is already full size: the bar's buttons go there as links
  const aiPage = pathname === "/ai" || pathname.startsWith("/ai/");
  const panelCtx = useAiPanel();
  const panel = aiPage ? null : panelCtx;
  const aiOn = aiPage || !!panel?.shown;
  const aiTile = `nav-ai ${aiOn ? "nav-ai-on" : ""}`;
  const aiFace = <span className="nav-ai-face"><Bot size={18} aria-hidden /></span>;
  const inboxPanel = useInboxPanel();

  // A user who can edit exactly ONE department jumps straight to it from the
  // Floor tab; everyone else (admins, multi-dept, view-only) opens the tab
  // onto its departments.
  // the line on screen — which of painting's two queues is lit
  const line = useActiveLine();
  // the screens the owner switched off for this account leave the menus too
  const canSee = useCanSee();
  // each entry with its line: the panels' painting is a screen of its own
  const worklistDepts = FLOOR_DEPTS.filter((d) => !UNLISTED_FLOOR_PAGES.has(d.path) && canSee(deptHref(d)));
  const deptOn = (d: FloorDept) => on(d.path) && line === d.line;
  const shown = (l: { href: string }) => canSee(l.href);
  // a tab whose own screen is off but one of its views is on opens on that view
  const reachable = (l: Item): Item | null => {
    const to = [l.href, ...(l.also ?? [])].find(canSee);
    return to ? (to === l.href ? l : { ...l, href: to, match: l.match ?? l.href }) : null;
  };
  const barTabs = (items: Item[]) => items
    .map(reachable).filter((l): l is Item => l !== null);
  // the Plan Tracker is a screen per line on one route, each switched on and
  // off apart: with this line's off and the other's on, its links open the other's
  const trackerTo = canSee("/tracker") ? null : PRODUCT_LINES.map((l) => hrefWithLine("/tracker", l)).find(canSee) ?? null;
  const afterFloorItems = AFTER_FLOOR.map((l): Item => (trackerTo && l.href === "/tracker"
    ? { ...l, href: trackerTo, match: "/tracker", places: l.places?.map((p) => (p.href === "/tracker" ? { ...p, href: trackerTo } : p)) }
    : l));
  const placeShown = (p: Place) => p.href === trackerTo || shown({ href: pathOf(p.href) });
  const beforeFloor = barTabs(BEFORE_FLOOR);
  const afterFloor = barTabs(afterFloorItems);
  const drawerTabs = [...BEFORE_FLOOR, ...afterFloorItems].filter(shown);
  const drawerViews = DRAWER_VIEWS.filter((l) => canSee(l.href));
  const deptEdits = worklistDepts.filter((d) => user.perms.includes(d.perm));
  const floor3d = canSee(FLOOR_3D.href);
  // someone who sees the 3D Floor opens the tab onto its places, their one department among them
  const singleDept = floor3d ? null : worklistDepts.length === 1 ? worklistDepts[0] : !user.isAdmin && deptEdits.length === 1 ? deptEdits[0] : null;

  const [tabMenu, setTabMenu] = useState<string | null>(null); // the tab whose places are open
  const [drawer, setDrawer] = useState(false); // mobile navigation drawer
  const navRef = useRef<HTMLElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null); // the drawer panel
  const drawerCloseRef = useRef<HTMLButtonElement>(null); // its ✕, focused on open
  // The sidebar's list scrolls, so it CLIPS anything that reaches beside it.
  // The folded sidebar's flyout is therefore fixed to the viewport and
  // anchored to its entry's measured rect, which no ancestor's overflow can cut off.
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  // the pointer may cross the gap between a tab and its panel without closing it
  const closeTimer = useRef<number | null>(null);
  const keepMenu = () => {
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    closeTimer.current = null;
  };
  const openMenu = (key: string, el: HTMLElement) => {
    keepMenu();
    const r = el.getBoundingClientRect();
    // beside the folded sidebar's entry, kept on screen near the bottom edge
    setMenuPos({ top: Math.max(8, Math.min(r.top, window.innerHeight - 360)), left: r.right + 8 });
    setTabMenu(key);
  };
  const closeMenuSoon = () => {
    keepMenu();
    closeTimer.current = window.setTimeout(() => setTabMenu(null), 150);
  };
  // a pointer resting on a tab — not one crossing the bar on its way elsewhere
  const hoverMenu = (key: string, el: HTMLElement) => {
    keepMenu();
    if (tabMenu === key) return;
    closeTimer.current = window.setTimeout(() => openMenu(key, el), tabMenu ? 0 : 120);
  };

  // close menus on navigation — state adjusted during render, not in an effect.
  // The query counts: painting's two queues are one path, two lines.
  const here = `${pathname}?${searchParams}`;
  const [prevPath, setPrevPath] = useState(here);
  if (prevPath !== here) {
    setPrevPath(here);
    setTabMenu(null); // picking a place closes its panel again
    setDrawer(false);
  }

  // close the dropdowns on outside click; close everything on Escape
  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (!(e.target as Element).closest?.("[data-nav-menu]")) setTabMenu(null);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setTabMenu(null);
        setDrawer(false);
      }
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  // The drawer is a dialog: focus moves onto its close button when it opens,
  // Tab and Shift+Tab stay inside it (the page behind is dimmed, not inert),
  // and focus goes back to where it came from — the ☰ button — when it closes.
  useEffect(() => {
    if (!drawer) return;
    const before = document.activeElement as HTMLElement | null;
    drawerCloseRef.current?.focus();
    const onKey = (e: KeyboardEvent) => trapTab(e, drawerRef.current);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      before?.focus?.();
    };
  }, [drawer]);

  // A flyout is fixed to where its entry WAS. Resizing the window or
  // scrolling the sidebar moves the entry out from under it, so close it
  // rather than leave a menu floating away from its tab.
  useEffect(() => {
    if (!tabMenu) return;
    const close = () => setTabMenu(null);
    const nav = navRef.current;
    window.addEventListener("resize", close);
    nav?.addEventListener("scroll", close);
    return () => {
      window.removeEventListener("resize", close);
      nav?.removeEventListener("scroll", close);
    };
  }, [tabMenu]);
  useEffect(() => keepMenu, []); // no timer outlives the bar
  // inside the tab on screen, a place keeps the line the address names
  const placeHref = useCarryLine();

  const under = (base: string) => pathname === base || pathname.startsWith(base + "/");
  // a page that is a place of its own under another lights only itself — in the bar's panel and in the drawer
  const on = (base: string) =>
    base === "/" ? pathname === "/" : under(base) && !NAV_PATHS.some((p) => p.startsWith(base + "/") && under(p));
  // a tab holding several views lights on any of them
  const isActive = (href: string, match?: string, also?: string[]) =>
    on(match ?? href) || (also ?? []).some(on);
  const floorActive = isActive("/worklist", undefined, [FLOOR_3D.href]);
  // what THIS account may open from the tools menu
  // a link with its own key follows the tick, admins included; one without
  // is an admin page
  const adminLinks = ADMIN.filter((l) => shown(l) && (l.perm ? user.perms.includes(l.perm) : user.isAdmin));
  // the whole tools menu in order — the desktop menu and the drawer list the same rows in the same colours
  const tools = [...adminLinks, ...(user.isAdmin && canSee(STANDARD_TIMES.href) ? [STANDARD_TIMES] : [])];
  const ownerTools = user.isOwner ? OWNER_TOOLS : [];
  const allTools = [...tools, ...ownerTools];
  const showTools = allTools.length > 0;
  const adminActive = allTools.some((l) => isActive(l.href));

  // the pages the search (Ctrl+K) offers: the ones this account's bar,
  // drawer and tools menu list, under the names they carry there
  const searchPages: SearchPage[] = [
    ...[...beforeFloor, ...afterFloor].flatMap((l) => l.places?.length
      ? l.places.filter(placeShown).map((p) => ({ href: p.href, label: p.label, group: l.label }))
      : [{ href: l.href, label: l.label }]),
    ...(floor3d ? [{ href: FLOOR_3D.href, label: FLOOR_3D.label, group: "Floor" }] : []),
    ...worklistDepts.map((d) => ({ href: deptHref(d), label: d.drawerLabel, group: "Floor" })),
    ...drawerViews.map((l) => ({ href: l.href, label: l.label })),
    { href: "/inbox", label: "Inbox" },
    ...(ai ? [{ href: "/ai", label: "AI assistant" }] : []),
    { href: "/trace", label: "Trace", group: "An order or a code, stage by stage" },
    ...allTools.map((l) => ({ href: l.href, label: l.label, group: "Admin" })),
  ];
  const search = useGlobalSearch(searchPages, user.id);

  /** One entry of the sidebar: a plain link, or a group of its places when it holds two or more. */
  const groupOf = (l: Item, id: string): SideGroupData => {
    const active = isActive(l.href, l.match, l.also);
    const places = (l.places ?? []).filter((p) => placeShown(p) && (on(pathOf(p.href)) || (pinnedLine(pathOf(p.href)) ?? line) === line));
    // places that are one page's views (?view=): the one on screen lights, and
    // a switch between them keeps the page's other choices (the day, the line)
    const views = places.map((p) => viewOf(p.href)).filter(Boolean);
    const view = searchParams.get("view");
    const placeOn = (p: Place) => on(pathOf(p.href)) && (viewOf(p.href) ? view === viewOf(p.href) : !view || !views.includes(view));
    const placeLink = (p: Place) => {
      if (!views.length || !on(pathOf(p.href))) return active ? placeHref(p.href) : p.href;
      const q = new URLSearchParams(searchParams.toString());
      const v = viewOf(p.href);
      if (v) q.set("view", v); else q.delete("view");
      return `${pathOf(p.href)}${q.size ? `?${q}` : ""}`;
    };
    if (places.length < 2) return { id, label: l.label, icon: l.icon, active, links: [{ href: l.href, label: l.label, icon: l.icon, on: active }] };
    return { id, label: l.label, icon: l.icon, active, links: places.map((p) => ({ href: placeLink(p), label: p.label, icon: p.icon, title: p.title, on: placeOn(p) })) };
  };
  const groupsOf = (items: Item[]) => items.map((l) => {
    const r = reachable(l);
    return r ? groupOf(r, l.href) : null;
  });
  const [materialGroup, shiftsGroup] = groupsOf(BEFORE_FLOOR);
  const [trackerGroup, dashGroup] = groupsOf(afterFloorItems);
  // Floor (the worklists): the 3D floor, then each line's departments in the order a piece passes them
  const floorGroup: SideGroupData | null = !(floor3d || worklistDepts.length > 0) ? null : singleDept
    ? { id: "floor", label: "Floor", icon: ListChecks, active: floorActive, links: [{ href: deptHref(singleDept), label: singleDept.drawerLabel, icon: singleDept.icon, on: floorActive }] }
    : {
        id: "floor", label: "Floor", icon: ListChecks, active: floorActive,
        links: [
          ...(floor3d ? [{ href: FLOOR_3D.href, label: FLOOR_3D.label, icon: FLOOR_3D.icon, title: FLOOR_3D.hint, on: on(FLOOR_3D.href) }] : []),
          ...LINE_GROUPS.flatMap((g) => worklistDepts.filter((d) => d.line === g.line)
            .map((d) => ({ href: deptHref(d), label: d.label, icon: d.icon, on: deptOn(d), section: g.label }))),
        ],
      };
  // the plant's day in the order it is read: the figures, the plan, the floor, what it used, who worked
  const opsGroups = [dashGroup, trackerGroup, floorGroup, materialGroup, shiftsGroup].filter((g): g is SideGroupData => g !== null);
  const adminGroup: SideGroupData | null = showTools
    ? {
        id: "admin", label: "Administration", icon: Settings, active: adminActive,
        links: [
          ...tools.map((l) => ({ href: l.href, label: l.label, icon: l.icon, title: l.desc, on: isActive(l.href) })),
          ...ownerTools.map((l) => ({ href: l.href, label: l.label, icon: l.icon, title: l.desc, on: isActive(l.href), section: "Owner" })),
        ],
      }
    : null;
  const sideGroups = [...opsGroups, ...(adminGroup ? [adminGroup] : [])];

  // where the page sits, for the top bar: its group, the line's section, the page
  const crumbs: string[] = (() => {
    for (const g of sideGroups) {
      const l = g.links.find((x) => x.on);
      if (!l) continue;
      if (g.links.length === 1) return l.label === g.label ? [g.label] : [g.label, l.label];
      if (l.label === g.label) return [g.label];
      return [g.label, ...(l.section && l.section !== "Owner" ? [l.section] : []), l.label];
    }
    if (isActive("/inbox")) return ["Inbox"];
    if (aiPage) return ["AI assistant"];
    if (on("/trace")) return ["Trace"];
    if (on("/automations")) return ["AI assistant", "Automations"];
    return [];
  })();

  // the sidebar's groups: open by hand, else open while the page is one of theirs
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const groupOpen = (g: SideGroupData) => openGroups[g.id] ?? g.active;
  const toggleGroup = (id: string) => setOpenGroups((s) => {
    const g = sideGroups.find((x) => x.id === id);
    return { ...s, [id]: !(s[id] ?? g?.active ?? false) };
  });
  const mini = useSyncExternalStore(subscribeSide, sideMini, serverMini);
  const toggleMini = () => {
    const html = document.documentElement;
    const next = html.dataset.side === "mini" ? "" : "mini";
    if (next) html.dataset.side = next; else delete html.dataset.side;
    try { localStorage.setItem(SIDE_KEY, next); } catch { /* a browser that keeps nothing folds for this visit only */ }
    setTabMenu(null);
  };
  const flyGroup = mini && tabMenu ? sideGroups.find((g) => g.id === tabMenu) ?? null : null;

  return (
    <>
    {/* ===== the sidebar: every place of the plant, by question (desktop) ===== */}
    <aside className="app-side no-print" aria-label="Main navigation">
      <Link href="/" className="side-brand" aria-label="ATC — home">
        <BrandLogo white eager className="side-logo-full" />
        {/* folded, the mark alone */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/atc_white.svg" alt="" aria-hidden className="side-logo-mark" />
      </Link>
      <nav ref={navRef} className="side-nav" aria-label="Pages">
        <p className="side-label">Operations</p>
        <ul className="side-list">
          {opsGroups.map((g) => (
            <SideGroup key={g.id} g={g} open={groupOpen(g)} mini={mini} flyOpen={tabMenu === g.id} onToggle={toggleGroup} onFly={(id, el, now) => (now ? (tabMenu === id ? setTabMenu(null) : openMenu(id, el)) : hoverMenu(id, el))} onFlyLeave={closeMenuSoon} />
          ))}
        </ul>
        {adminGroup && (
          <>
            <p className="side-label">Administration</p>
            <ul className="side-list">
              <SideGroup g={adminGroup} open={groupOpen(adminGroup)} mini={mini} flyOpen={tabMenu === adminGroup.id} onToggle={toggleGroup} onFly={(id, el, now) => (now ? (tabMenu === id ? setTabMenu(null) : openMenu(id, el)) : hoverMenu(id, el))} onFlyLeave={closeMenuSoon} />
            </ul>
          </>
        )}
      </nav>
      <div className="side-foot">
        <button type="button" onClick={toggleMini} className="side-item" aria-pressed={mini} aria-label={mini ? "Expand the sidebar" : "Collapse the sidebar"} title={mini ? "Expand the sidebar" : "Collapse the sidebar"}>
          {mini ? <PanelLeftOpen size={18} className="side-icon" /> : <PanelLeftClose size={18} className="side-icon" />}
          <span className="side-text">Collapse</span>
        </button>
      </div>
      {/* folded: a group's places beside it */}
      {flyGroup && menuPos && (
        <div
          id={`side-fly-${slug(flyGroup.id)}`}
          data-nav-menu
          role="group"
          aria-label={flyGroup.label}
          style={{ top: menuPos.top, left: menuPos.left }}
          onMouseEnter={keepMenu}
          onMouseLeave={closeMenuSoon}
          className="side-fly nav-drop nav-drop-left"
        >
          <p className="side-fly-head">{flyGroup.label}</p>
          {flyGroup.links.map((l, i) => (
            <div key={l.href}>
              {l.section && l.section !== flyGroup.links[i - 1]?.section && <p className="side-fly-section" aria-hidden>{l.section}</p>}
              <Link href={l.href} className={`fly-link ${l.on ? "fly-link-on" : ""}`} aria-current={l.on ? "page" : undefined} title={l.title}>
                <l.icon size={15} className="shrink-0" />
                {l.label}
              </Link>
            </div>
          ))}
        </div>
      )}
    </aside>

    {/* ===== the top bar: where you are, search, the assistant, the inbox, the account ===== */}
    <header className="app-top no-print">
      {/* below a laptop: the drawer */}
      <button
        type="button"
        onClick={() => setDrawer(true)}
        aria-label="Open navigation menu"
        aria-expanded={drawer}
        className="top-icon top-menu -ml-1"
      >
        <Menu size={20} />
      </button>
      <Link href="/" className="lg:hidden flex items-center shrink-0 min-w-0" aria-label="ATC — home">
        <BrandLogo eager className="logo-on-light h-5 w-auto max-[400px]:h-4" />
        <BrandLogo white eager className="logo-on-dark h-5 w-auto max-[400px]:h-4" />
      </Link>
      {crumbs.length > 0 && (
        <nav aria-label="Breadcrumb" className="top-crumbs hidden lg:flex">
          <ol>
            {crumbs.map((c, i) => (
              <li key={`${i}-${c}`} aria-current={i === crumbs.length - 1 ? "page" : undefined}>
                {i > 0 && <ChevronRight size={13} aria-hidden className="top-crumb-sep" />}
                {c}
              </li>
            ))}
          </ol>
        </nav>
      )}

      <div className="ml-auto flex items-center gap-1 md:gap-1.5 shrink-0">
        {/* the search that opens from anywhere — Ctrl+K too; the narrowest phones have no room for it here, so it is the drawer's first row there */}
        <button type="button" onClick={search.show} className="top-search max-[379px]:!hidden" aria-label="Search (Ctrl+K)" title="Search (Ctrl+K)" aria-keyshortcuts="Control+K Meta+K">
          <Search size={16} aria-hidden />
          <span className="top-search-text">Search…</span>
          <kbd className="top-kbd">Ctrl K</kbd>
        </button>
        {/* the AI assistant, opening its window (components/AiPanel) — on its
            own pages, where it is already full size, a link there */}
        {ai && (panel ? (
          <button type="button" onClick={() => panel.toggle()} className={aiTile} aria-expanded={aiOn} aria-label="AI assistant" title="AI assistant">{aiFace}</button>
        ) : (
          <Link href="/ai" className={aiTile} aria-current={aiPage ? "page" : undefined} aria-label="AI assistant" title="AI assistant">{aiFace}</Link>
        ))}
        {/* the inbox — alerts and reports — for everyone. It opens as a window of its own. */}
        <InboxBell
          initial={inbox.unread}
          active={isActive("/inbox") || !!inboxPanel?.shown}
          onOpen={inboxPanel && !isActive("/inbox") ? inboxPanel.toggle : undefined}
        />
        {/* the account: one round button — the person's photo — opening
            their name, photo, dark mode, install and sign out */}
        <div className="shrink-0 flex items-center md:border-l md:border-[var(--border)] md:pl-2.5 md:ml-1">
          <UserMenu user={user} />
        </div>
      </div>
      {/* ===== mobile navigation drawer ===== */}
      {drawer && (
        <div className="lg:hidden fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Navigation">
          <button
            type="button"
            aria-label="Close menu"
            onClick={() => setDrawer(false)}
            className="absolute inset-0 bg-black/45 backdrop-blur-[2px] animate-[drawerfade_0.2s_ease-out]"
          />
          <div ref={drawerRef} className="absolute left-0 top-0 h-full w-[300px] max-w-[85vw] bg-surface text-foreground shadow-2xl flex flex-col animate-[drawerslide_0.22s_ease-out]">
            {/* drawer head */}
            <div className="drawer-head">
              <BrandLogo white alt="ATC" className="h-6 w-auto" />
              <button
                ref={drawerCloseRef}
                type="button"
                onClick={() => setDrawer(false)}
                aria-label="Close menu"
                className="drawer-close"
              >
                <X size={16} />
              </button>
            </div>

            {/* signed-in user */}
            <div className="px-4 py-3 border-b flex items-center gap-3">
              <Avatar id={user.id} name={user.name} url={user.avatarUrl} size={36} />
              <div className="min-w-0">
                <div className="text-sm font-bold truncate">{user.name}</div>
                <div className="text-xs text-muted">{user.isOwner ? "Owner" : user.isAdmin ? "Administrator" : "Signed in"}</div>
              </div>
            </div>

            {/* links */}
            <nav className="flex-1 overflow-y-auto py-1">
              <button type="button" className={`menu-row drawer-link ${toneAt(0)} min-[380px]:!hidden`} onClick={() => { setDrawer(false); search.show(); }}>
                <span className="tone-tile" aria-hidden><Search size={16} /></span>
                Search
              </button>
              {floor3d && (
                <>
                  <p className="drawer-label">Floor</p>
                  <MenuRow className="drawer-link" href={FLOOR_3D.href} label={FLOOR_3D.label} icon={FLOOR_3D.icon} active={on(FLOOR_3D.href)} tone={0} />
                </>
              )}
              {LINE_GROUPS.map((g) => {
                const depts = worklistDepts.filter((d) => d.line === g.line);
                return depts.length > 0 && (
                  <div key={g.line} role="group" aria-label={`Floor — ${g.label}`}>
                    <p className="drawer-label">Floor · {g.label}</p>
                    {depts.map((d, i) => (
                      <MenuRow key={deptHref(d)} className="drawer-link" href={deptHref(d)} label={d.drawerLabel} icon={d.icon} active={deptOn(d)} tone={i} />
                    ))}
                  </div>
                );
              })}
              <p className="drawer-label">Production</p>
              {drawerTabs.map((l, i) => (
                <MenuRow key={l.href} className="drawer-link" href={l.href} label={l.label} icon={l.icon} active={isActive(l.href, l.match)} tone={i} />
              ))}

              {/* on desktop these sit behind a tab's own switcher; the drawer
                  has the room to list them, so a phone reaches them in one tap */}
              <p className="drawer-label">More</p>
              {drawerViews.map((l, i) => (
                <MenuRow key={l.href} className="drawer-link" href={l.href} label={l.label} icon={l.icon} active={isActive(l.href, l.match)} tone={i} />
              ))}
              {ai && (
                <button
                  type="button"
                  onClick={() => {
                    setDrawer(false);
                    if (panel) panel.openTab("chat");
                  }}
                  className={`menu-row drawer-link ${toneAt(drawerViews.length)} ${aiOn ? "menu-row-on" : ""}`}
                >
                  <span className="tone-tile" aria-hidden><Bot size={16} /></span>
                  AI assistant
                </button>
              )}

              {showTools && <p className="drawer-label">Admin tools</p>}
              {allTools.map((l, i) => (
                <MenuRow key={l.href} className="drawer-link" href={l.href} label={l.label} icon={l.icon} active={isActive(l.href)} tone={i} />
              ))}
            </nav>

            {/* drawer foot */}
            <div className="border-t p-3 space-y-2">
              <span className="sm:hidden block"><ThemeToggle wide /></span>
              <InstallApp wide />
              <form action={signOut}>
                <button type="submit" className="btn btn-secondary w-full text-bad-fg">
                  <LogOut size={16} />
                  Sign out
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
      {search.modal}
    </header>
    </>
  );
}
