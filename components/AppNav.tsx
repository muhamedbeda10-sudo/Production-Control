"use client";

import Link from "next/link";
import { BrandLogo } from "@/components/BrandLogo";
import { pageTone } from "@/lib/domain/pageTone";
import { usePathname, useSearchParams } from "next/navigation";
import { Fragment, useEffect, useRef, useState } from "react";
import { Menu, X, LogOut, Search } from "lucide-react";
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

/** One entry of the menus: a Tracking page, or a section (Setup) — its pages or views under it. */
interface SideEntry { id: string; label: string; icon: NavIcon; href: string; on: boolean; items: SideLink[] }
interface SideLink { href: string; label: string; icon: NavIcon; on: boolean }
/** One category of the sidebar (Beda 16-12, #927): its links in one coloured block, its name over it when it is a
 *  page's views (the Log) or a section's pages (Setup); the Tracking pages of their own share the first block. */
interface SideGroup { id: string; label: string | null; links: SideLink[] }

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

  // close menus on navigation — state adjusted during render, not in an effect.
  // The query counts: painting's two queues are one path, two lines.
  const hereKey = `${pathname}?${searchParams}`;
  const [prevPath, setPrevPath] = useState(hereKey);
  if (prevPath !== hereKey) {
    setPrevPath(hereKey);
    setDrawer(false);
  }

  // Escape closes the drawer
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setDrawer(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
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
  // the sidebar's categories (#927): the Tracking pages of their own first, then each page's views (the Log) and
  // each section's pages (Setup), every one its own block and colour
  const groups: SideGroup[] = [];
  for (const e of entries) {
    if (e.items.length) groups.push({ id: e.id, label: e.label, links: e.items });
    else if (groups[0]?.label === null) groups[0].links.push(e);
    else groups.unshift({ id: "pages", label: null, links: [e] });
  }
  const sideLink = (l: SideLink) => {
    const Icon = NAV_ICON[l.icon];
    return (
      <li key={l.href}>
        <Link href={l.href} className={`side-item ${l.on ? "side-item-on" : ""}`} aria-current={l.on ? "page" : undefined} title={l.label}>
          <Icon size={18} className="side-icon" aria-hidden />
          <span className="side-text">{l.label}</span>
        </Link>
      </li>
    );
  };

  return (
    <>
    {/* ===== the sidebar: every place of the plant, by question (desktop) ===== */}
    <aside className="app-side no-print" aria-label="Main navigation">
      <Link href="/" className="side-brand" aria-label="ATC — home">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/atc_white.svg" alt="" aria-hidden className="side-logo-mark" />
      </Link>
      {/* a strip that never opens (Beda 16-12, #927): every page named in it, by category, each in its colour */}
      <nav className="side-nav" aria-label="Pages">
        {groups.map((g) => (
          <div key={g.id} className="side-group" data-cat={g.id} data-on={g.links.some((l) => l.on) || undefined}>
            {g.label && <p className="side-head">{g.label}</p>}
            <ul className="side-list" aria-label={g.label ?? undefined}>{g.links.map(sideLink)}</ul>
          </div>
        ))}
      </nav>
    </aside>

    {/* ===== the top bar: where you are, page tools, search and account ===== */}
    <header className="app-top no-print">
      {/* (#842, #1182) no title on screen: the page's actions with the search and the account; the page's filters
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
