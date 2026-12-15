"use client";

import Link from "next/link";
import { BrandLogo } from "@/components/BrandLogo";
import { pageTone } from "@/lib/domain/pageTone";
import { usePathname, useSearchParams } from "next/navigation";
import { Fragment, useEffect, useRef, useState } from "react";
import { Menu, X, LogOut, Search, ChevronDown } from "lucide-react";
import { appNav, navHere, navSearchPages, type NavIcon, type NavPage, type NavSection, type SectionId } from "@/lib/domain/appNav";
import { mainHref } from "@/lib/domain/navBar";
import { carryPeriod } from "@/lib/domain/filterCarry";
import { MenuRow, NAV_ICON } from "@/components/NavBits";
import { TopPlace } from "@/components/TopPlace";
import { ThemeToggle } from "@/components/ThemeToggle";
import { InstallApp } from "@/components/InstallApp";
import { useCanSee } from "@/components/TabAccess";
import { useGlobalSearch } from "@/components/useGlobalSearch";
import type { SearchPage } from "@/lib/domain/globalSearch";
import { useActiveLine, useCarryLine } from "@/components/LineContext";
import { Avatar, UserMenu } from "@/components/UserMenu";
import { signOut } from "@/lib/signOut";
import { Drawer } from "@/components/Modal";
import { toneAt } from "@/lib/domain/tones";

/** The section whose pages are the menu's own entries (#842: no wrapper, no headers) and the phone's bottom tabs. */
const FLAT_SECTION: SectionId = "tracking";
/** The sections whose pages show either line: a link between them keeps the line on screen. */
const LINE_SECTIONS: ReadonlySet<SectionId> = new Set(["tracking"]);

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

/** A section's pages as the drawer's rows. */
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

/** One entry of the sidebar (#842): a Tracking page, its views folded under it (the Log), or a section (Setup) with
 *  its pages folded under it. */
interface SideEntry { id: string; label: string; icon: NavIcon; href: string; on: boolean; items: { href: string; label: string; icon: NavIcon; on: boolean }[] }

function PageIcon({ icon }: { icon: NavPage["icon"] }) {
  const Icon = NAV_ICON[icon];
  return <Icon size={16} aria-hidden />;
}

export function AppNav({ user }: { user: NavUser }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // the page's colour, by its area — the table heads, bars and headings follow it (app/globals.css, html[data-tone])
  const tone = pageTone(pathname);
  useEffect(() => { document.documentElement.dataset.tone = tone; }, [tone]);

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
  const drawerCloseRef = useRef<HTMLButtonElement>(null); // its ✕, focused on open
  // The sidebar rests as a strip of icons and opens over the page while the
  // pointer is on it — after a breath, so a pointer only crossing it opens
  // nothing (a quarter second: a pointer heading for a table's first column passes by), and it stays a moment after the pointer leaves. A keyboard opens
  // it by tabbing in; a touch screen by a first tap on it.
  const [peek, setPeek] = useState(false);
  // the sidebar's tree: the entry on screen stands open unless shut by its arrow; another opens by its arrow
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const [shut, setShut] = useState<ReadonlySet<string>>(new Set());
  const flip = (set: ReadonlySet<string>, id: string) => { const n = new Set(set); if (n.has(id)) n.delete(id); else n.add(id); return n; };
  const toggleEntry = (e: SideEntry) => (e.on ? setShut((v) => flip(v, e.id)) : setOpened((v) => flip(v, e.id)));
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
      }
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  useEffect(() => clearPeek, []); // no timer outlives the bar
  // inside the section on screen, a page keeps the line the address names (the pages that show either line)
  const carryLine = useCarryLine();
  // a page that shows every line at once (the Dashboard) is opened with none
  const allLines = new Set(sections.flatMap((s) => s.pages.filter((p) => p.allLines).map((p) => p.href)));
  // and every link takes the day or period picked on screen to a screen that reads one (#842, lib/domain/filterCarry)
  const onScreen = searchParams.toString();
  const go = (s: NavSection) => (href: string) => carryPeriod(s.on && LINE_SECTIONS.has(s.id) && !allLines.has(href) ? carryLine(href) : href, onScreen);

  const opsSections = sections.filter((s) => s.id !== "setup");
  const setupSection = sections.find((s) => s.id === "setup") ?? null;
  // the pages the search (Ctrl+K) offers: every page and view of the menu under a name of its own
  const searchPages: SearchPage[] = [
    ...navSearchPages(opsSections),
    ...navSearchPages(setupSection ? [setupSection] : []),
  ];
  const search = useGlobalSearch(searchPages, user.id);

  // the sidebar's entries (#842, Beda 15-12: flat, clear): Tracking's pages each an entry of their own, a page's views
  // folded under it (the Log); every other section one entry, its pages folded under it (Setup)
  const entries: SideEntry[] = sections.flatMap((s): SideEntry[] => {
    const link = go(s);
    if (s.id === FLAT_SECTION) {
      return s.pages.map((p) => ({ id: p.id, label: p.label, icon: p.icon, href: link(p.href), on: p.on,
        items: p.views.map((v) => ({ href: link(v.href), label: v.label, icon: v.icon, on: v.on })) }));
    }
    return [{ id: s.id, label: s.label, icon: s.icon, href: link(mainHref(s.pages)), on: s.on,
      items: s.pages.length > 1 || s.pages.some((p) => p.views.length) ? s.pages.flatMap((p) => (p.views.length ? p.views : [p]).map((x) => ({ href: link(x.href), label: x.label, icon: x.icon, on: x.on }))) : [] }];
  });
  // the phone's bottom bar: Tracking's pages a thumb reaches in one tap, then More (the drawer)
  const bottomEntries = entries.filter((e) => sections.find((s) => s.id === FLAT_SECTION)?.pages.some((p) => p.id === e.id));
  const sideEntry = (e: SideEntry) => {
    const Icon = NAV_ICON[e.icon];
    const tree = e.items.length > 0;
    const open = tree && (e.on ? !shut.has(e.id) : opened.has(e.id));
    const lit = e.on && !e.items.some((i) => i.on);
    return (
      <li key={e.id}>
        <div className="side-row">
          <Link href={e.href} className={`side-item ${e.on ? "side-item-on" : ""}`} aria-current={lit ? "page" : e.on ? "true" : undefined}>
            <Icon size={18} className="side-icon" />
            <span className="side-text">{e.label}</span>
          </Link>
          {tree && (
            <button type="button" className="side-fold" aria-expanded={open} aria-controls={`side-sub-${e.id}`} aria-label={`${e.label} — ${open ? "hide" : "show"} its pages`}
              onClick={() => toggleEntry(e)}>
              <ChevronDown size={14} className={open ? "rotate-180" : ""} aria-hidden />
            </button>
          )}
        </div>
        {open && (
          <ul id={`side-sub-${e.id}`} className="side-sub">
            {e.items.map((i) => (
              <li key={i.href}>
                <Link href={i.href} className={`side-subitem ${i.on ? "side-subitem-on" : ""}`} aria-current={i.on ? "page" : undefined}>
                  <PageIcon icon={i.icon} />
                  <span className="side-text">{i.label}</span>
                </Link>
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
      onPointerEnter={(e) => { if (e.pointerType === "mouse") { setHover(true); peekSoon(true, 250); } }}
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
        <ul className="side-list">
          {entries.map(sideEntry)}
        </ul>
      </nav>
    </aside>

    {/* ===== the top bar: where you are, page tools, search and account ===== */}
    <header className="app-top no-print">
      {/* three rows (#842): the page's title and its actions with the search and the account; the page's filters
          (components/LiftedBar) as this bar's second row; the page's tabs first in the page */}
      <TopPlace here={here} />
      <div id="top-slot" className="top-slot" />
      <div id="top-actions" className="top-actions no-print" />

      <div className="top-end">
        {/* the search that opens from anywhere — Ctrl+K too; the narrowest phones have no room for it here, so it is the drawer's first row there */}
        <button type="button" onClick={search.show} className="top-search max-[379px]:!hidden" aria-label="Search… Ctrl K" title="Search (Ctrl+K)" aria-keyshortcuts="Control+K Meta+K">
          <Search size={16} aria-hidden />
          <span className="top-search-text">Search…</span>
          <kbd className="top-kbd">Ctrl K</kbd>
        </button>
        {/* the account: one round button — the person's photo — opening
            their name, photo, dark mode, install and sign out */}
        <div className="shrink-0 flex items-center md:border-l md:border-[var(--border)] md:pl-2.5 md:ml-1">
          <UserMenu user={user} />
        </div>
      </div>
      {/* ===== mobile navigation drawer ===== */}
      {drawer && (
        <Drawer label="Menu" onClose={() => setDrawer(false)} initialFocus={drawerCloseRef} className="lg:hidden" panelClassName="left-0 w-[300px] max-w-[85vw] ps-[env(safe-area-inset-left,0px)] animate-[drawerslide_0.22s_ease-out]">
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
                {s.pages.length > 1 && s.id !== FLAT_SECTION && <p className="drawer-label">{s.label}</p>}
                <PageRows pages={s.pages} go={go(s)} views />
              </div>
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
        </Drawer>
      )}
      {search.modal}
    </header>

    {/* ===== the phone's bottom bar (below a laptop): Tracking's pages, and More (the drawer) ===== */}
    <nav className="app-bottom no-print" aria-label="Sections">
      {bottomEntries.map((e) => {
        const Icon = NAV_ICON[e.icon];
        return (
          <Link key={e.id} href={e.href} className={`bottom-tab ${e.on ? "bottom-tab-on" : ""}`} aria-current={e.on ? "page" : undefined}>
            <span className="bottom-ico" aria-hidden><Icon size={20} /></span>
            <span className="bottom-text">{e.label}</span>
          </Link>
        );
      })}
      <button type="button" className="bottom-tab" onClick={() => setDrawer(true)} aria-expanded={drawer} aria-label="More — every page">
        <span className="bottom-ico" aria-hidden><Menu size={20} /></span>
        <span className="bottom-text" aria-hidden>More</span>
      </button>
    </nav>
    </>
  );
}
