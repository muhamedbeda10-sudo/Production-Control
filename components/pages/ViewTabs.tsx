"use client";

import { useEffect, useRef, type ComponentProps } from "react";
import { useRouter } from "next/navigation";
import { Segmented, Tabs } from "hadi-ui";
import { formatFigure } from "@/lib/domain/format";

/** The views of a page; a count stands only where something waits, so 0 is not written. On a phone they stand on one line wider than the screen: the one shown is brought into sight, again when their room changes (the side panel, a narrow window). */
export function ViewTabs(p: ComponentProps<typeof Tabs>) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    // told once at the start and at each new width; the row alone moves, never the page: a page read halfway down stays there
    const seen = new ResizeObserver(() => {
      const tab = el.querySelector<HTMLElement>("[aria-current], [aria-selected=true]");
      for (let row = tab?.parentElement; tab && row && el.contains(row); row = row.parentElement) {
        const t = tab.getBoundingClientRect(), r = row.getBoundingClientRect();
        row.scrollLeft += t.left + t.width / 2 - r.left - r.width / 2;
      }
    });
    seen.observe(el);
    return () => seen.disconnect();
  }, [p.value]);
  return <div ref={box} className="new-tabs"><Tabs {...p} tabs={p.tabs.map((t) => ({ ...t, count: t.count || undefined }))} /></div>;
}

/** The lists inside one view (the strip's `sub`): each has its own address, so a link and Back open it as it was. */
export function SubViews({ label, value, views }: { label: string; value: string; views: readonly { value: string; label: string; href: string; count?: number }[] }) {
  const router = useRouter();
  if (views.length < 2) return null;
  return <Segmented label={label} value={value} onChange={(v) => { const to = views.find((x) => x.value === v); if (to) router.push(to.href); }} options={views.map((x) => ({ value: x.value, label: x.count ? `${x.label} (${formatFigure(x.count)})` : x.label }))} />;
}
