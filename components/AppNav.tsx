"use client";

import Link from "next/link";
import { BrandLogo } from "@/components/BrandLogo";
import { pageTone } from "@/lib/domain/pageTone";
import { usePathname, useSearchParams } from "next/navigation";
import { Fragment, useEffect, useId, useRef, useState } from "react";
import {
  Menu, X, LogOut, Search, Settings, ClipboardList, Table2, BookOpenCheck, ListChecks, Users, ClipboardCheck, Wrench, Sparkles, HardHat, Factory, History, Layers, Boxes, ChartColumn, Clock, Bot, Rotate3d,
  ChevronRight, ChevronUp, Truck, CalendarRange, Cog, CirclePlus, Library, Database, Files, Route,
} from "lucide-react";
import { PLANNER_PAGE, PLANNER_SECTIONS, plannerHref, plannerSectionOf, type PlannerGroup } from "@/lib/domain/planning";
import { tabTap } from "@/lib/domain/navBar";

const CUTPLAN_HREF = "/cutplan";
import { LaserCutterIcon, WeldingIcon, PowderCoatIcon } from "@/components/icons";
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

/** Planning's pages in the menu, each by its own icon. */
const PLANNER_ICON: Record<string, Item["icon"]> = {
  "/planning/": Files, "/planning/new/": CirclePlus, "/planning/library/": Library, "/planning/database/": Database,
};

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
// Every department records on its page — Fabrication there and on the Plan
// Tracker alike; the panels' three stages (Punching with its press) on their
// pages alone: the LV Plan Tracker only reads.
type FloorDept = { path: string; label: string; drawerLabel: string; icon: Item["icon"]; perm: string; line: ProductLine };
const FLOOR_DEPTS: readonly FloorDept[] = [
  { path: "/worklist/cut", label: "Fabrication", drawerLabel: "Fabrication Worklist", icon: LaserCutterIcon, perm: "cut.edit", line: "TR" },
  { path: "/worklist/welding", label: "Welding", drawerLabel: "Welding Worklist", icon: WeldingIcon, perm: "welding.edit", line: "TR" },
  { path: "/worklist/shotblast", label: "Shot Blast", drawerLabel: "Shot Blast Worklist", icon: Sparkles, perm: "tracker.shp", line: "TR" },
  { path: "/worklist/painting", label: "Painting", drawerLabel: "Painting Worklist", icon: PowderCoatIcon, perm: "painting.edit", line: "TR" },
  { path: "/worklist/delivered", label: "Delivered", drawerLabel: "Delivered", icon: Truck, perm: "tracker.delivered", line: "TR" },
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
//   Material     → the nesting sheets
//   Tracking     → the tracker, the daily log, the close-out log and Trace
const MATERIAL_PLACES: Place[] = [
  { href: "/material", label: "Material", icon: Layers, title: "Every material entry — the units made of an order's part and the sheets and bars they took" },
];
const TRACKER_PLACES: Place[] = [
  { href: "/tracker", label: "Plan Tracker", icon: Table2, title: "One row per order, every stage" },
  { href: "/handover", label: "Daily log", icon: BookOpenCheck, title: "Every entry the floor recorded, as the tracker adds them up — an admin corrects them here" },
  { href: "/closeout", label: "Closing", icon: Boxes, title: "What still waits to be closed on the ERP (Odoo) — a closed row moves to the Daily log" },
  { href: "/dashboards/closeout", label: "Closed dashboard", icon: ChartColumn, title: "What was closed on the ERP, day by day per product, against the days before" },
  { href: "/trace", label: "Trace", icon: Route, title: "An order or a code, stage by stage" },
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

// Floor is not an item of its own (its departments come from FLOOR_DEPTS),
// so the tabs on either side of it are two lists.
const BEFORE_FLOOR: Item[] = [
  // nesting is decided before a single sheet is cut
  placesTab("/material", "Material", Layers, MATERIAL_PLACES),
  // who worked today, how long, on what — the supervisors' page; its views are its places
  placesTab("/shifts", "Shifts", Clock, SHIFTS_PLACES),
];
const AFTER_FLOOR: Item[] = [
  placesTab("/tracker", "Tracking", Table2, TRACKER_PLACES),
];


/** Every page the bar and the drawer link to, by path. */
const NAV_PATHS: readonly string[] = [...new Set([...MATERIAL_PLACES, ...TRACKER_PLACES, ...SHIFTS_PLACES].map((p) => pathOf(p.href)))];

// The registry, where every plan is imported: the first step of Planning
// (the planner takes the week's plan from it). An admin page.
const ORDERS = { href: "/orders", label: "Orders Registry", desc: "Master MO list and the plan import — monthly & weekly", icon: ClipboardList };

// `perm` opens an entry to a non-admin holding that permission — the rest of
// the list stays admin-only, exactly as it was. Planning's library and
// database go between the two lists: after the plant and its people, before
// the change history.
type AdminItem = Item & { desc: string; perm?: string };
const ADMIN_BEFORE_PLANNING: AdminItem[] = [
  { href: "/admin/plant", label: "Plant Setup", desc: "Places, work centres and machines — and who works each machine", icon: Factory, perm: "plant.manage" },
  { href: "/admin/workers", label: "Production Workers", desc: "The shop-floor people of every department — the shift log and the hand-outs", icon: HardHat, perm: "workers.manage" },
];
const ADMIN_AFTER_PLANNING: AdminItem[] = [
  { href: "/admin/history", label: "Change history", desc: "Who changed what, and when — and deleted rows put back", icon: History },
];

// Last in Administration (the sidebar, the drawer, the search), under "Owner": the owner's own two.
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
type SideLink = { href: string; label: string; icon: Item["icon"]; title?: string; on: boolean; section?: string; main?: boolean };
/** One entry of the sidebar: a question of the plant, and the places it holds. */
type SideGroupData = { id: string; label: string; icon: Item["icon"]; active: boolean; links: SideLink[] };

/** A group's places as the phone's rows (the drawer, the bottom bar's sheet): a line's name over its departments. */
function GroupRows({ links }: { links: SideLink[] }) {
  return links.map((l, i) => (
    <Fragment key={l.href}>
      {l.section && l.section !== links[i - 1]?.section && <p className="drawer-sublabel">{l.section}</p>}
      <MenuRow className="drawer-link" href={l.href} label={l.label} icon={l.icon} active={l.on} tone={i} />
    </Fragment>
  ));
}

const slug = (id: string) => id.replace(/[^a-z0-9]/gi, "") || "home";

/** An entry of the sidebar. A group of one place is a plain link; a group of
 *  several opens its places under it (a disclosure) — shown once the sidebar
 *  is open, its icon alone while it rests as a strip. */
function SideGroup({ g, open, onToggle }: { g: SideGroupData; open: boolean; onToggle: (id: string) => void }) {
  const Icon = g.icon;
  const single = g.links.length === 1 ? g.links[0] : null;
  if (single) {
    return (
      <li>
        <Link href={single.href} className={`side-item ${g.active ? "side-item-on" : ""}`} aria-current={single.on ? "page" : undefined}>
          <Icon size={18} className="side-icon" />
          <span className="side-text">{g.label}</span>
        </Link>
      </li>
    );
  }
  const subId = `side-sub-${slug(g.id)}`;
  return (
    <li>
      <button type="button" className={`side-item ${g.active ? "side-item-on" : ""}`} aria-expanded={open} aria-controls={subId} onClick={() => onToggle(g.id)}>
        <Icon size={18} className="side-icon" />
        <span className="side-text">{g.label}</span>
        <ChevronRight size={14} className={`side-chev ${open ? "rotate-90" : ""}`} aria-hidden />
      </button>
      {open && (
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
  const deptEdits = worklistDepts.filter((d) => user.perms.includes(d.perm));
  const floor3d = canSee(FLOOR_3D.href);
  // the cutting-plan app under this app's address — for whom it is opened (its key)
  const planning = canSee(PLANNER_PAGE);
  // the accepted plan on the machines, ticked as it is cut
  const cutplan = canSee(CUTPLAN_HREF);
  // someone who sees the 3D Floor opens the tab onto its places, their one department among them
  const singleDept = floor3d ? null : worklistDepts.length === 1 ? worklistDepts[0] : !user.isAdmin && deptEdits.length === 1 ? deptEdits[0] : null;

  const [drawer, setDrawer] = useState(false); // mobile navigation drawer
  const [sheet, setSheet] = useState<string | null>(null); // the phone bar's lit tab, its places open
  const drawerRef = useRef<HTMLDivElement>(null); // the drawer panel
  const drawerCloseRef = useRef<HTMLButtonElement>(null); // its ✕, focused on open
  const sheetRef = useRef<HTMLDivElement>(null); // the bottom bar's sheet, its lit place focused on open
  // The sidebar rests as a strip of icons and opens over the page while the
  // pointer is on it — after a breath, so a pointer only crossing it opens
  // nothing, and it stays a moment after the pointer leaves. A keyboard opens
  // it by tabbing in; a touch screen by a first tap on it.
  const [peek, setPeek] = useState(false);
  const [hover, setHover] = useState(false);
  const peekTimer = useRef<number | null>(null);
  const touched = useRef(false);
  const clearPeek = () => {
    if (peekTimer.current !== null) window.clearTimeout(peekTimer.current);
    peekTimer.current = null;
  };
  const peekSoon = (open: boolean, ms: number) => {
    clearPeek();
    peekTimer.current = window.setTimeout(() => setPeek(open), ms);
  };

  // close menus on navigation — state adjusted during render, not in an effect.
  // The query counts: painting's two queues are one path, two lines.
  const here = `${pathname}?${searchParams}`;
  const [prevPath, setPrevPath] = useState(here);
  if (prevPath !== here) {
    setPrevPath(here);
    setDrawer(false);
    setSheet(null);
    // a place picked: the sidebar folds back, unless the pointer is still on it
    if (!hover) setPeek(false);
  }

  // close the dropdowns on outside click; close everything on Escape
  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (!(e.target as Element).closest?.(".app-side")) setPeek(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setPeek(false);
        setDrawer(false);
        setSheet(null);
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

  // the sheet opens with focus on its lit place (else its first), so a keyboard or a screen reader starts there
  // and focus goes back to the tab when it closes
  useEffect(() => {
    if (!sheet) return;
    const before = document.activeElement as HTMLElement | null;
    const box = sheetRef.current;
    (box?.querySelector<HTMLElement>("[aria-current=page]") ?? box?.querySelector<HTMLElement>("a"))?.focus();
    return () => { if (before?.isConnected) before.focus(); };
  }, [sheet]);

  useEffect(() => clearPeek, []); // no timer outlives the bar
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
  // what THIS account may open in Administration: a link with its own key
  // follows the tick, admins included; one without is an admin page
  const adminOpen = (l: AdminItem) => shown(l) && (l.perm ? user.perms.includes(l.perm) : user.isAdmin);
  const ownerTools = user.isOwner ? OWNER_TOOLS : [];
  const orders = shown(ORDERS) && user.isAdmin;
  const ordersOn = isActive(ORDERS.href, undefined, ["/import"]);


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
  const [trackerGroup] = groupsOf(afterFloorItems);
  // Floor (the worklists): the 3D floor, then each line's departments in the order a piece passes them.
  // The phone bar's Floor tab opens the first department this person records in (main).
  const floorGroup: SideGroupData | null = !(floor3d || worklistDepts.length > 0) ? null : singleDept
    ? { id: "floor", label: "Floor", icon: ListChecks, active: floorActive, links: [{ href: deptHref(singleDept), label: singleDept.drawerLabel, icon: singleDept.icon, on: floorActive }] }
    : {
        id: "floor", label: "Floor", icon: ListChecks, active: floorActive,
        links: [
          ...(floor3d ? [{ href: FLOOR_3D.href, label: FLOOR_3D.label, icon: FLOOR_3D.icon, title: FLOOR_3D.hint, on: on(FLOOR_3D.href) }] : []),
          ...LINE_GROUPS.flatMap((g) => worklistDepts.filter((d) => d.line === g.line)
            .map((d) => ({ href: deptHref(d), label: d.label, icon: d.icon, on: deptOn(d), section: g.label, main: d === deptEdits[0] }))),
        ],
      };
  // Planning: the planning app in its frame on /planner (lit there), and the Machine plan
  const cutplanOn = isActive(CUTPLAN_HREF);
  const planningOn = isActive(PLANNER_PAGE);
  // Planning's own pages (it hides its menu in the frame): the one open lights
  const plannerSection = planningOn ? plannerSectionOf(searchParams.get("p")) : null;
  const plannerLinks = (group: PlannerGroup): SideLink[] => (planning ? PLANNER_SECTIONS.filter((sec) => sec.group === group)
    .map((sec) => ({ href: plannerHref(sec.path), label: sec.label, icon: PLANNER_ICON[sec.path] ?? CalendarRange, on: plannerSection === sec.path, main: sec.main })) : []);
  // the plan's way, in order: the week's plan imported, a plan built, the plans, the accepted one on the machines
  const planningLinks: SideLink[] = [
    ...(orders ? [{ href: ORDERS.href, label: ORDERS.label, icon: ORDERS.icon, title: ORDERS.desc, on: ordersOn }] : []),
    ...plannerLinks("planning"),
    ...(cutplan ? [{ href: CUTPLAN_HREF, label: "Machine plan", icon: Cog, on: cutplanOn }] : []),
  ];
  const planningGroup: SideGroupData | null = planningLinks.length
    ? { id: "planning", label: "Planning", icon: CalendarRange, active: planningLinks.some((l) => l.on), links: planningLinks }
    : null;
  // the plant's day in the order it is read: the plan built, the plan tracked, the floor, what it used, who worked
  const opsGroups = [planningGroup, trackerGroup, floorGroup, materialGroup, shiftsGroup].filter((g): g is SideGroupData => g !== null);
  // Administration: the plant and its people, Planning's library and database, the change history; the owner's own two last
  const toolLink = (l: { href: string; label: string; icon: Item["icon"]; desc: string }): SideLink => ({ href: l.href, label: l.label, icon: l.icon, title: l.desc, on: isActive(l.href) });
  const adminSideLinks: SideLink[] = [
    ...ADMIN_BEFORE_PLANNING.filter(adminOpen).map(toolLink),
    ...plannerLinks("admin"),
    ...ADMIN_AFTER_PLANNING.filter(adminOpen).map(toolLink),
    ...ownerTools.map((l) => ({ ...toolLink(l), section: "Owner" })),
  ];
  const adminGroup: SideGroupData | null = adminSideLinks.length
    ? { id: "admin", label: "Administration", icon: Settings, active: adminSideLinks.some((l) => l.on), links: adminSideLinks }
    : null;
  const sideGroups = [...opsGroups, ...(adminGroup ? [adminGroup] : [])];

  // the pages the search (Ctrl+K) offers: every group of the sidebar in its
  // order, each place under its group's name — a tab's places on both lines
  // (the sidebar shows the line on screen), the Floor's departments by their
  // full names, all of them (the menu may show one person a single department)
  // a group's id is its tab's address as listed; a tab moved to one of its views keeps that in `match`
  const tabOf = new Map([...beforeFloor, ...afterFloor].flatMap((l) => [[l.href, l], [l.match ?? l.href, l]] as const));
  const pagesOf = (g: SideGroupData): SearchPage[] => {
    if (g.id === "floor") return [
      ...(floor3d ? [{ href: FLOOR_3D.href, label: FLOOR_3D.label, group: g.label }] : []),
      ...worklistDepts.map((d) => ({ href: deptHref(d), label: d.drawerLabel, group: g.label })),
    ];
    const places = tabOf.get(g.id)?.places?.filter(placeShown);
    return places?.length
      ? places.map((p) => ({ href: p.href, label: p.label, group: g.label }))
      : g.links.map((l) => ({ href: l.href, label: l.label, group: g.label }));
  };
  const searchPages: SearchPage[] = [
    ...opsGroups.flatMap(pagesOf),
    { href: "/inbox", label: "Inbox" },
    ...(ai ? [{ href: "/ai", label: "AI assistant" }] : []),
    ...(adminGroup ? pagesOf(adminGroup) : []),
  ];
  const search = useGlobalSearch(searchPages, user.id);

  // the phone's bottom bar: the four questions a thumb reaches, then More (the drawer)
  const bottomGroups = [planningGroup, trackerGroup, floorGroup, shiftsGroup].filter((g): g is SideGroupData => g !== null);
  const sheetGroup = sheet ? bottomGroups.find((g) => g.id === sheet) ?? null : null;

  // the sidebar's groups: open by hand, else open while the page is one of theirs
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const groupOpen = (g: SideGroupData) => openGroups[g.id] ?? g.active;
  const toggleGroup = (id: string) => setOpenGroups((s) => {
    const g = sideGroups.find((x) => x.id === id);
    return { ...s, [id]: !(s[id] ?? g?.active ?? false) };
  });

  return (
    <>
    {/* ===== the sidebar: every place of the plant, by question (desktop) ===== */}
    <aside
      className="app-side no-print"
      aria-label="Main navigation"
      data-open={peek || undefined}
      onPointerEnter={(e) => { if (e.pointerType === "mouse") { setHover(true); peekSoon(true, 120); } }}
      onPointerLeave={(e) => { if (e.pointerType === "mouse") { setHover(false); peekSoon(false, 200); } }}
      onPointerDown={(e) => { touched.current = e.pointerType !== "mouse"; }}
      onClickCapture={(e) => {
        // a touch screen has no hover: its first tap opens the strip, the next one picks
        if (peek || !touched.current) return;
        e.preventDefault();
        e.stopPropagation();
        setPeek(true);
      }}
      onFocus={(e) => { if (e.target.matches(":focus-visible")) { clearPeek(); setPeek(true); } }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null) && !hover) setPeek(false); }}
    >
      <Link href="/" className="side-brand" aria-label="ATC — home">
        <BrandLogo white eager className="side-logo-full" />
        {/* resting as a strip, the mark alone */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/atc_white.svg" alt="" aria-hidden className="side-logo-mark" />
      </Link>
      <nav className="side-nav" aria-label="Pages">
        <p className="side-label">Operations</p>
        <ul className="side-list">
          {opsGroups.map((g) => <SideGroup key={g.id} g={g} open={groupOpen(g)} onToggle={toggleGroup} />)}
        </ul>
        {adminGroup && (
          <>
            <p className="side-label">Administration</p>
            <ul className="side-list">
              <SideGroup g={adminGroup} open={groupOpen(adminGroup)} onToggle={toggleGroup} />
            </ul>
          </>
        )}
      </nav>
    </aside>

    {/* ===== the top bar: where you are, search, the assistant, the inbox, the account ===== */}
    <header className="app-top no-print">
      {/* below a laptop the drawer opens from the bottom bar's More */}
      <Link href="/" className="lg:hidden flex items-center shrink-0 min-w-0" aria-label="ATC — home">
        <BrandLogo eager className="logo-on-light h-5 w-auto max-[400px]:h-4" />
        <BrandLogo white eager className="logo-on-dark h-5 w-auto max-[400px]:h-4" />
      </Link>
      {/* a laptop up: the page's filter bar moves up here when it fits the
          row (components/FilterControls FilterBar) — no page name, the
          sidebar's lit link says where you are */}
      <div id="top-slot" className="top-slot" />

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

            {/* links: the sidebar's groups in its order; a group of one place is a row of its own */}
            <nav className="flex-1 overflow-y-auto py-1">
              <button type="button" className={`menu-row drawer-link ${toneAt(0)} min-[380px]:!hidden`} onClick={() => { setDrawer(false); search.show(); }}>
                <span className="tone-tile" aria-hidden><Search size={16} /></span>
                Search
              </button>
              {sideGroups.map((g) => (
                <div key={g.id} role="group" aria-label={g.label} className={g.links.length === 1 ? "drawer-solo" : undefined}>
                  {g.links.length > 1 && <p className="drawer-label">{g.label}</p>}
                  <GroupRows links={g.links} />
                </div>
              ))}
              {ai && (
                <div className="drawer-solo">
                  <button
                    type="button"
                    onClick={() => {
                      setDrawer(false);
                      if (panel) panel.openTab("chat");
                    }}
                    className={`menu-row drawer-link ${toneAt(1)} ${aiOn ? "menu-row-on" : ""}`}
                  >
                    <span className="tone-tile" aria-hidden><Bot size={16} /></span>
                    AI assistant
                  </button>
                </div>
              )}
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

    {/* ===== the phone's bottom bar (below a laptop): Planning, Tracking, Floor, Shifts, and More (the drawer) ===== */}
    <nav className="app-bottom no-print" aria-label="Sections">
      {bottomGroups.map((g) => {
        const tap = tabTap(g.links, g.active);
        if (!tap) return null;
        const Icon = g.icon;
        const face = (
          <>
            <span className="bottom-ico" aria-hidden><Icon size={20} /></span>
            <span className="bottom-text">{g.label}</span>
          </>
        );
        return "go" in tap ? (
          <Link key={g.id} href={tap.go} className={`bottom-tab ${g.active ? "bottom-tab-on" : ""}`} aria-current={g.active ? "page" : undefined}>{face}</Link>
        ) : (
          // the lit tab: its places, in a sheet over the bar
          <button key={g.id} type="button" className="bottom-tab bottom-tab-on" aria-expanded={sheet === g.id} aria-controls="bottom-sheet"
            onClick={() => setSheet((s) => (s === g.id ? null : g.id))}>
            {face}
            <ChevronUp size={12} className={`bottom-chev ${sheet === g.id ? "rotate-180" : ""}`} aria-hidden />
          </button>
        );
      })}
      <button type="button" className="bottom-tab" onClick={() => { setSheet(null); setDrawer(true); }} aria-expanded={drawer} aria-label="More — every page">
        <span className="bottom-ico" aria-hidden><Menu size={20} /></span>
        <span className="bottom-text" aria-hidden>More</span>
      </button>
    </nav>
    {sheetGroup && (
      <div className="bottom-sheet-wrap no-print">
        <button type="button" className="bottom-sheet-scrim" aria-label="Close" tabIndex={-1} onClick={() => setSheet(null)} />
        {/* a pick closes it, the page on screen too (its address does not change) */}
        <div id="bottom-sheet" ref={sheetRef} className="bottom-sheet" role="group" aria-label={sheetGroup.label}
          onClick={(e) => { if ((e.target as Element).closest("a")) setSheet(null); }}>
          <p className="drawer-label !pt-1">{sheetGroup.label}</p>
          <GroupRows links={sheetGroup.links} />
        </div>
      </div>
    )}
    </>
  );
}
