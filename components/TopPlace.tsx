"use client";

import type { NavHere } from "@/lib/domain/appNav";

/** The page's title at the start of the top bar (#842: the first row names the screen): the page, and the view of it
 *  on screen ("Log › Attendance"). The views themselves are listed in the sidebar and the phone's drawer. */
export function TopPlace({ here }: {
  /** The section, page and view on screen (lib/domain/appNav navHere) — null off the menu. */
  here: NavHere;
}) {
  if (!here) return <div className="top-place" />;
  const { page, view } = here;
  return (
    <div className="top-place">
      <span className="top-title">
        {page.label}
        {view && view.label !== page.label && <span className="top-title-view"> › {view.label}</span>}
      </span>
    </div>
  );
}
