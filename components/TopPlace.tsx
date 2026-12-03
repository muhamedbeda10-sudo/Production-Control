"use client";

import Link from "next/link";
import { Fragment, useEffect, useId, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import type { NavPage, NavSection, NavView } from "@/lib/domain/appNav";
import { MenuRow, NAV_ICON, type IconType } from "@/components/NavBits";

// The start of the top bar (spec #103): where you are, and the way to its
// neighbours. The open page's NAME — pressing it lists the section's pages —
// then the page's VIEWS: a switch of up to three, a picker for more (the
// Floor's departments). The page's own controls follow in the bar's slot
// (components/FilterControls LiftedBar).

/** A button and the list it opens under it: a disclosure — closed by Esc
 *  (focus back on the button), a press outside it, a pick, or the page changing. */
function Disclosure({ label, face, className, resetKey, children }: {
  /** Said to a screen reader: what the list holds. */
  label: string;
  face: React.ReactNode;
  className: string;
  /** The address on screen: the list closes when it changes. */
  resetKey: string;
  children: React.ReactNode;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  // closed on navigation — state adjusted during render, not in an effect
  const [seen, setSeen] = useState(resetKey);
  if (seen !== resetKey) { setSeen(resetKey); setOpen(false); }

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); btn.current?.focus(); } };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onKey); };
  }, [open]);

  return (
    <div className="relative min-w-0" ref={box}>
      <button ref={btn} type="button" className={className} aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)}>
        {face}
        <ChevronDown size={14} className={`top-chev ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {open && (
        // a pick closes it, the page on screen too (its address does not change)
        <div id={id} role="group" aria-label={label} className="nav-drop nav-drop-left top-pop" onClick={(e) => { if ((e.target as Element).closest("a")) setOpen(false); }}>
          {children}
        </div>
      )}
    </div>
  );
}

function Face({ icon: Icon, text }: { icon: IconType; text: string }) {
  return <><Icon size={16} className="top-name-icon" /><span className="truncate">{text}</span></>;
}

/** The page's views: a switch of icons for up to three (their names beside
 *  them from a tablet up), a picker under the open view's name for more and
 *  for the Floor's departments. */
function Views({ page, view, go, resetKey }: { page: NavPage; view: NavView | null; go: (href: string) => string; resetKey: string }) {
  // departments (listed under their line) are always a picker: two of them share a name and an icon
  if (page.views.length <= 3 && !page.views.some((v) => v.group)) {
    return (
      <nav className="seg top-views" aria-label={`${page.label} — views`}>
        {page.views.map((v) => {
          const Icon = NAV_ICON[v.icon];
          return (
            <Link key={v.href} href={go(v.href)} className={`seg-icon ${v.on ? "on" : ""}`} aria-current={v.on ? "page" : undefined} aria-label={v.label} title={v.title ?? v.full}>
              <Icon size={15} />
              <span className="top-view-text" aria-hidden>{v.label}</span>
            </Link>
          );
        })}
      </nav>
    );
  }
  const shown = view ?? page.views[0];
  // the two lines' Painting: the open one says whose it is
  const twin = !!view?.group && page.views.some((v) => v !== view && v.label === view.label);
  return (
    <Disclosure label={`${page.label} — views`} className="top-pick" resetKey={resetKey} face={<Face icon={NAV_ICON[shown.icon]} text={view ? (twin ? `${view.label} · ${view.group}` : view.label) : "Choose…"} />}>
      {page.views.map((v, i) => (
        <Fragment key={v.href}>
          {v.group && v.group !== page.views[i - 1]?.group && <p className="drawer-sublabel">{v.group}</p>}
          <MenuRow className="menu-row-sm" href={go(v.href)} label={v.label} icon={NAV_ICON[v.icon]} active={v.on} tone={i} />
        </Fragment>
      ))}
    </Disclosure>
  );
}

export function TopPlace({ here, name, go, resetKey }: {
  /** The section, page and view on screen (lib/domain/appNav navHere) — null off the menu. */
  here: { section: NavSection; page: NavPage; view: NavView | null } | null;
  /** The name of a page that is in no section (the inbox, the assistant). */
  name?: string;
  /** A link inside the section on screen keeps the line the address names. */
  go: (href: string) => string;
  resetKey: string;
}) {
  if (!here) return name ? <div className="top-place"><span className="top-name">{name}</span></div> : null;
  const { section, page, view } = here;
  const face = <Face icon={NAV_ICON[page.icon]} text={page.label} />;
  return (
    <div className="top-place">
      {section.pages.length > 1 ? (
        <Disclosure label={`${section.label} — pages`} className="top-name top-name-btn" resetKey={resetKey} face={face}>
          <p className="drawer-label !px-2 !pt-1">{section.label}</p>
          {section.pages.map((p, i) => (
            <MenuRow key={p.id} href={go(p.href)} label={p.label} hint={p.title} icon={NAV_ICON[p.icon]} active={p.on} tone={i} />
          ))}
        </Disclosure>
      ) : (
        <span className="top-name">{face}</span>
      )}
      {page.views.length > 0 && <Views page={page} view={view} go={go} resetKey={resetKey} />}
    </div>
  );
}
