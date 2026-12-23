"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";
import { appNav, navHere, type NavPage } from "@/lib/domain/appNav";
import { carryPeriod } from "@/lib/domain/filterCarry";
import { formatFigure } from "@/lib/domain/format";
import { NAV_ICON } from "@/components/NavBits";
import { useCarryLine } from "@/components/LineContext";
import { useNavCounts } from "@/components/flow/navCounts";
import { useCanSee } from "@/components/TabAccess";
import { useGlobalSearch } from "@/components/useGlobalSearch";
import { SetupMenu } from "@/components/SetupMenu";

// The shell (ADR 0130): one white bar on top with the five pages, each with what waits on it, the day and the shift of
// the page on screen (#top-slot, components/flow/DayBar), the search and the Setup button. A phone keeps the day, the
// search and Setup on top and the five pages in a bar at the thumb. lib/domain/appNav.ts is the menu.

export interface NavUser {
  id: number;
  name: string;
  isAdmin: boolean;
  /** The app's owner: the only one who sees Users. */
  isOwner?: boolean;
  /** Their own photo; none shows their initials. */
  avatarUrl?: string | null;
}

export function AppNav({ user }: { user: NavUser }) {
  const pathname = usePathname(), query = useSearchParams().toString();
  const canSee = useCanSee(), counts = useNavCounts();
  const nav = appNav({ canSee, isAdmin: user.isAdmin, isOwner: !!user.isOwner }, { pathname, search: query });
  const search = useGlobalSearch(nav.search, user.id);
  // every link takes the day or period picked along, and the line on screen where the page reads one
  const carryLine = useCarryLine();
  const go = (p: NavPage) => carryPeriod(p.allLines ? p.href : carryLine(p.href), query);
  // a count comes after its page: its pill stands from the start, as wide as `room`, so the names never move under the
  // pointer (#1270) and the pill always fills its place (#1275); none waiting is said quietly, not left as a hole
  const waits: Record<string, { n: number | undefined; word: string; room: string; tone: string }> = {
    orders: { n: counts.late, word: "late", room: "00 late", tone: "fl-late" },
    records: { n: counts.missing, word: "missing", room: "00 missing", tone: "fl-warn" },
    handover: { n: counts.toLog, word: "to log", room: "000 to log", tone: "fl-warn" },
  };
  const here = navHere(nav);

  return (
    <>
      <header className="app-top no-print">
        <Link href="/" className="top-brand" aria-label="ATC, home">ATC</Link>
        <nav className="top-pages" aria-label="Pages">
          {nav.pages.map((p) => {
            const w = waits[p.id];
            return (
              <Link key={p.id} href={go(p)} className="top-page" aria-current={p.on ? "page" : undefined} title={p.title}>
                <span className="top-page-name" data-room={p.label}>{p.label}</span>
                {w && <span className={`top-count ${w.n ? w.tone : ""}`} data-room={w.room}>{w.n !== undefined && <span> {formatFigure(w.n)} {w.word}</span>}</span>}
              </Link>
            );
          })}
        </nav>
        {here && <span className="sr-only">{here.label}</span>}
        <div id="top-slot" className="top-slot" />
        <button type="button" onClick={search.show} className="top-search" aria-label="Find an MO or BoM, Ctrl K" title="Find an MO, a BoM or a page (Ctrl+K)" aria-keyshortcuts="Control+K Meta+K">
          <Search size={16} aria-hidden /><span className="top-search-text">Find an MO or BoM</span>
        </button>
        <SetupMenu user={user} links={nav.setup.map((p) => ({ ...p, href: carryPeriod(p.href, query) }))} />
        {search.modal}
      </header>

      <nav className="app-bottom no-print" aria-label="Pages">
        {nav.pages.map((p) => {
          const Icon = NAV_ICON[p.icon];
          return (
            <Link key={p.id} href={go(p)} className="bottom-tab" aria-current={p.on ? "page" : undefined}>
              <Icon size={20} aria-hidden /><span>{p.label}</span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}
