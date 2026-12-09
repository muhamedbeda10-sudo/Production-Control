"use client";

import Link from "next/link";
import type { NavHere, NavPage, NavView } from "@/lib/domain/appNav";
import { NAV_ICON, type IconType } from "@/components/NavBits";

// The start of the top bar: where you are. The open page's NAME (read to a screen reader only, Beda 09-12: the
// room goes to the page's controls), then its VIEWS: a switch of up to three; for more (the Floor's departments) the open
// one's name alone. The lists of a section's pages and of a page's views are
// in the sidebar and the drawer (components/AppNav, Beda 08-12: no lists in
// the top bar). The page's own controls follow in the bar's slot
// (components/LiftedBar).

function Face({ icon: Icon, text }: { icon: IconType; text: string }) {
  return <><Icon size={16} className="top-name-icon" /><span className="truncate">{text}</span></>;
}

/** The page's views: a switch of icons for up to three (their names beside
 *  them from a tablet up); for more, and for the Floor's departments, the open
 *  view's name — the list is in the sidebar. */
function Views({ page, view, go }: { page: NavPage; view: NavView | null; go: (href: string) => string }) {
  // departments (listed under their line) are never a switch: two of them share a name and an icon
  if (page.views.length <= 3 && !page.views.some((v) => v.group)) {
    return (
      <nav className="seg flex-none" aria-label={`${page.label} — views`}>
        {page.views.map((v) => {
          const Icon = NAV_ICON[v.icon];
          return (
            <Link key={v.href} href={go(v.href)} className={`seg-icon ${v.on ? "on" : ""}`} aria-current={v.on ? "page" : undefined} aria-label={v.label} title={v.title ? `${v.label} — ${v.title}` : v.label}>
              <Icon size={15} />
              <span className="hidden md:inline" aria-hidden>{v.label}</span>
            </Link>
          );
        })}
      </nav>
    );
  }
  if (!view) return null;
  // the two lines' Painting: the open one says whose it is
  const twin = !!view.group && page.views.some((v) => v !== view && v.label === view.label);
  return <span className="top-view"><Face icon={NAV_ICON[view.icon]} text={twin ? `${view.label} · ${view.group}` : view.label} /></span>;
}

export function TopPlace({ here, name, go }: {
  /** The section, page and view on screen (lib/domain/appNav navHere) — null off the menu. */
  here: NavHere;
  /** The name of a page that is in no section (the inbox, the assistant). */
  name?: string;
  /** A link inside the section on screen keeps the line the address names. */
  go: (href: string) => string;
}) {
  // no page name on show (Beda 09-12 16:00: the bar's room goes to the page's controls); a screen reader still hears it
  if (!here) return name ? <span className="sr-only">{name}</span> : null;
  const { page, view } = here;
  if (page.views.length === 0) return <span className="sr-only">{page.label}</span>;
  return (
    <div className="top-place">
      <span className="sr-only">{page.label}</span>
      <Views page={page} view={view} go={go} />
    </div>
  );
}
