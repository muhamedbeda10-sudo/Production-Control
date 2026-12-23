"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/** A page's main table on the page's own scroll: its head and the open group's name stay under the top bar, and Back comes
 *  back to the same row. Where its columns do not fit it scrolls sideways inside itself instead, and nothing is pinned. */
export function PinnedTable({ label, children }: { label: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null), [fits, setFits] = useState(false);
  useEffect(() => {
    const el = box.current, table = el?.firstElementChild;
    if (!el || !table) return;
    const see = new ResizeObserver(() => setFits(table.scrollWidth <= el.clientWidth));
    see.observe(el);
    see.observe(table);
    return () => see.disconnect();
  }, []);
  return <div ref={box} className="fl-scroll" data-pinned={fits || undefined} tabIndex={fits ? undefined : 0} role="region" aria-label={label}>{children}</div>;
}
