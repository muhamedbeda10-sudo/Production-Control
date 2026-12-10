"use client";

import Link from "next/link";
import { BrandLogo } from "@/components/BrandLogo";
import { pageTone } from "@/lib/domain/pageTone";
import { usePathname, useSearchParams } from "next/navigation";
import { Fragment, useEffect, useRef, useState } from "react";
import { Menu, X, LogOut, Search, Bot, ChevronUp, ChevronDown } from "lucide-react";
import { appNav, navHere, navSearchPages, type NavPage, type NavSection, type SectionId } from "@/lib/domain/appNav";
import { mainHref, tabTap } from "@/lib/domain/navBar";
import { MenuRow, NAV_ICON } from "@/components/NavBits";
import { TopPlace } from "@/components/TopPlace";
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
import { signOut } from "@/lib/signOut";
import { trapTab } from "@/components/Modal";
import { toneAt } from "@/lib/domain/tones";

/** The phone's bottom bar, in its order; the rest of the menu is behind More. */
const BOTTOM_SECTIONS: readonly SectionId[] = ["dashboard", "planning", "tracking", "shifts"];
/** The sections whose pages show either line: a link between them keeps the line on screen. */
const LINE_SECTIONS: ReadonlySet<SectionId> = new Set(["tracking", "material", "shifts"]);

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

/** A section's pages as the phone's rows (the drawer, the bottom bar's sheet). */
function PageRows({ pages, go, views = false }: { pages: NavPage[]; go: (href: string) => string; views?: boolean }) {
  return pages.map((p, i) => (
    <Fragment key={p.id}>
      <MenuRow className="drawer-link" href={go(p.href)} label={p.label} icon={NAV_ICON[p.icon]} active={p.on && !(views && p.views.length)} tone={i} />
      {/* the drawer: a page's views under it, since the top bar lists none (Beda 08-12) */}
      {views && p.views.map((v, j) => (
        <Fragment key={v.href}>
          {v.group && v.group !== p.views[j - 1]?.group && <p className="drawer-sublabel !pl-12">{v.group}</p>}
          <MenuRow className="drawer-link drawer-view" href={go(v.href)} label={v.label} icon={NAV_ICON[v.icon]} active={v.on} tone={j} />
        </Fragment>
      ))}
    </Fragment>
  ));
}

/** The pages that sit in no section: named in the top bar, and found by the search. */
const INBOX: SearchPage = { href: "/inbox", label: "Inbox" };
const AI_PAGE: SearchPage = { href: "/ai", label: "AI assistant" };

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

  // the line on screen — which of painting's two queues is lit
  const line = useActiveLine();
  // the screens the owner switched off for this account leave the menus too
  const canSee = useCanSee();
  // the one menu (lib/domain/appNav): sections, their pages, a page's views — and what the address lights
  const sections = appNav(
    { canSee, isAdmin: user.isAdmin, isOwner: !!user.isOwner, perms: user.perms },
    { pathname, search: searchParams.toString(), line },
  );
  const here = navHere(sections);

  const [drawer, setDrawer] = useState(false); // mobile navigation drawer
  const [sheet, setSheet] = useState<string | null>(null); // the phone bar's lit tab, its pages open
  const drawerRef = useRef<HTMLDivElement>(null); // the drawer panel
  const drawerCloseRef = useRef<HTMLButtonElement>(null); // its ✕, focused on open
  const sheetRef = useRef<HTMLDivElement>(null); // the bottom bar's sheet, its lit place focused on open
  // The sidebar rests as a strip of icons and opens over the page while the
  // pointer is on it — after a breath, so a pointer only crossing it opens
  // nothing, and it stays a moment after the pointer leaves. A keyboard opens
  // it by tabbing in; a touch screen by a first tap on it.
  const [peek, setPeek] = useState(false);
  // the sidebar's tree: the section on screen stands open unless shut by its arrow; another opens by its arrow
  const [opened, setOpened] = useState<ReadonlySet<SectionId>>(new Set());
  const [shut, setShut] = useState<ReadonlySet<SectionId>>(new Set());
  const flip = (set: ReadonlySet<SectionId>, id: SectionId) => { const n = new Set(set); if (n.has(id)) n.delete(id); else n.add(id); return n; };
  const toggleSection = (s: NavSection) => (s.on ? setShut((v) => flip(v, s.id)) : setOpened((v) => flip(v, s.id)));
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
  const hereKey = `${pathname}?${searchParams}`;
  const [prevPath, setPrevPath] = useState(hereKey);
  if (prevPath !== hereKey) {
    setPrevPath(hereKey);
    setDrawer(false);
    setSheet(null);
    // a page picked: the sidebar folds back, unless the pointer is still on it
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
  // inside the section on screen, a page keeps the line the address names (the pages that show either line)
  const carryLine = useCarryLine();
  const go = (s: NavSection) => (href: string) => (s.on && LINE_SECTIONS.has(s.id) ? carryLine(href) : href);
  const onInbox = pathname === "/inbox" || pathname.startsWith("/inbox/");

  const opsSections = sections.filter((s) => s.id !== "admin");
  const adminSection = sections.find((s) => s.id === "admin") ?? null;
  // the pages the search (Ctrl+K) offers: every page and view of the menu under a name of its own
  const searchPages: SearchPage[] = [
    ...navSearchPages(opsSections),
    INBOX,
    ...(ai ? [AI_PAGE] : []),
    ...navSearchPages(adminSection ? [adminSection] : []),
  ];
  const search = useGlobalSearch(searchPages, user.id);

  // the phone's bottom bar: the four questions a thumb reaches, then More (the drawer)
  const bottomSections = BOTTOM_SECTIONS.map((id) => sections.find((s) => s.id === id)).filter((s): s is NavSection => !!s);
  const sheetSection = sheet ? bottomSections.find((s) => s.id === sheet) ?? null : null;
  /** A section's entry in the sidebar: a link to the page it opens on, and under it — while the sidebar is open —
   *  its pages and each page's views (Beda 08-12: the lists live here, not in the top bar). The section on screen
   *  stands open; another opens by its arrow. */
  const sideEntry = (s: NavSection) => {
    const Icon = NAV_ICON[s.icon];
    const to = mainHref(s.pages);
    const link = go(s);
    // a section of one page with no views has nothing to list under it
    const tree = s.pages.length > 1 || s.pages.some((p) => p.views.length > 0);
    const open = tree && (s.on ? !shut.has(s.id) : opened.has(s.id));
    return (
      <li key={s.id}>
        <div className="side-row">
          <Link href={link(to)} className={`side-item ${s.on ? "side-item-on" : ""}`} aria-current={s.on ? (s.pages.some((p) => p.on && p.href === to) ? "page" : "true") : undefined}>
            <Icon size={18} className="side-icon" />
            <span className="side-text">{s.label}</span>
          </Link>
          {tree && (
            <button type="button" className="side-fold" aria-expanded={open} aria-controls={`side-sub-${s.id}`} aria-label={`${s.label} — ${open ? "hide" : "show"} its pages`}
              onClick={() => toggleSection(s)}>
              <ChevronDown size={14} className={open ? "rotate-180" : ""} aria-hidden />
            </button>
          )}
        </div>
        {open && (
          <ul id={`side-sub-${s.id}`} className="side-sub">
            {s.pages.map((p) => (
              <li key={p.id}>
                {(s.pages.length > 1 || p.views.length === 0) && (
                  <Link href={link(p.href)} className={`side-subitem ${p.on && !p.views.length ? "side-subitem-on" : ""} ${p.views.length ? "side-subhead" : ""}`} aria-current={p.on && !p.views.length ? "page" : undefined}>
                    <span className="side-text">{p.label}</span>
                  </Link>
                )}
                {p.views.length > 0 && (
                  <ul className={s.pages.length > 1 ? "side-sub side-sub-2" : "side-sub-flat"}>
                    {p.views.map((v, i) => (
                      <li key={v.href}>
                        {/* departments: their line's name once, over its first */}
                        {v.group && v.group !== p.views[i - 1]?.group && <p className="side-group">{v.group}</p>}
                        <Link href={link(v.href)} className={`side-subitem ${v.on ? "side-subitem-on" : ""}`} aria-current={v.on ? "page" : undefined}>
                          <span className="side-text">{v.label}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </li>
    );
  };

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
          {opsSections.map(sideEntry)}
        </ul>
        {adminSection && (
          <>
            <p className="side-label">Administration</p>
            <ul className="side-list">
              {sideEntry(adminSection)}
            </ul>
          </>
        )}
      </nav>
    </aside>

    {/* ===== the top bar: where you are, search, the assistant, the inbox, the account ===== */}
    <header className="app-top no-print">
      {/* where you are: the page's name, then its views (their lists are in the sidebar) */}
      <TopPlace here={here} name={onInbox ? INBOX.label : aiPage ? AI_PAGE.label : undefined} go={here ? go(here.section) : (h) => h} />
      {/* the page's own bar of filters and tools moves up here (components/LiftedBar):
          beside the name while it fits on the line, else on a second row of this bar */}
      <div id="top-slot" className="top-slot" />

      <div className="top-end">
        {/* the search that opens from anywhere — Ctrl+K too; the narrowest phones have no room for it here, so it is the drawer's first row there */}
        <button type="button" onClick={search.show} className="top-search max-[379px]:!hidden" aria-label="Search… Ctrl K" title="Search (Ctrl+K)" aria-keyshortcuts="Control+K Meta+K">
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
          active={onInbox || !!inboxPanel?.shown}
          onOpen={inboxPanel && !onInbox ? inboxPanel.toggle : undefined}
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
          <div ref={drawerRef} className="absolute left-0 top-0 h-full w-[300px] max-w-[85vw] ps-[env(safe-area-inset-left,0px)] bg-surface text-foreground shadow-2xl flex flex-col animate-[drawerslide_0.22s_ease-out]">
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

            {/* links: the sidebar's sections in its order, each one's pages under its name; a section of one page is a row of its own */}
            <nav className="flex-1 overflow-y-auto py-1">
              <button type="button" className={`menu-row drawer-link ${toneAt(0)} min-[380px]:!hidden`} onClick={() => { setDrawer(false); search.show(); }}>
                <span className="tone-tile" aria-hidden><Search size={16} /></span>
                Search
              </button>
              {sections.map((s) => (
                <div key={s.id} role="group" aria-label={s.label} className={s.pages.length === 1 ? "drawer-solo" : undefined}>
                  {s.pages.length > 1 && <p className="drawer-label">{s.label}</p>}
                  <PageRows pages={s.pages} go={go(s)} views />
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
      {bottomSections.map((s) => {
        const tap = tabTap(s.pages, s.on);
        if (!tap) return null;
        const Icon = NAV_ICON[s.icon];
        const face = (
          <>
            <span className="bottom-ico" aria-hidden><Icon size={20} /></span>
            <span className="bottom-text">{s.label}</span>
          </>
        );
        return "go" in tap ? (
          <Link key={s.id} href={tap.go} className={`bottom-tab ${s.on ? "bottom-tab-on" : ""}`} aria-current={s.on ? "page" : undefined}>{face}</Link>
        ) : (
          // the lit tab: its pages, in a sheet over the bar
          <button key={s.id} type="button" className="bottom-tab bottom-tab-on" aria-expanded={sheet === s.id} aria-controls="bottom-sheet"
            onClick={() => setSheet((v) => (v === s.id ? null : s.id))}>
            {face}
            <ChevronUp size={12} className={`bottom-chev ${sheet === s.id ? "rotate-180" : ""}`} aria-hidden />
          </button>
        );
      })}
      <button type="button" className="bottom-tab" onClick={() => { setSheet(null); setDrawer(true); }} aria-expanded={drawer} aria-label="More — every page">
        <span className="bottom-ico" aria-hidden><Menu size={20} /></span>
        <span className="bottom-text" aria-hidden>More</span>
      </button>
    </nav>
    {sheetSection && (
      <div className="bottom-sheet-wrap no-print">
        <button type="button" className="bottom-sheet-scrim" aria-label="Close" tabIndex={-1} onClick={() => setSheet(null)} />
        {/* a pick closes it, the page on screen too (its address does not change) */}
        <div id="bottom-sheet" ref={sheetRef} className="bottom-sheet" role="group" aria-label={sheetSection.label}
          onClick={(e) => { if ((e.target as Element).closest("a")) setSheet(null); }}>
          <p className="drawer-label !pt-1">{sheetSection.label}</p>
          <PageRows pages={sheetSection.pages} go={go(sheetSection)} />
        </div>
      </div>
    )}
    </>
  );
}
