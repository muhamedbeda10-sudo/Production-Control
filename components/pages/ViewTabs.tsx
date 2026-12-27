"use client";

import { useEffect, useRef, type ComponentProps } from "react";
import { Tabs } from "hadi-ui";

/** The views of a page; a count stands only where something waits, so 0 is not written. On a phone they stand on one line wider than the screen: the one shown is brought into sight, again when their room changes (the side panel, a narrow window). */
export function ViewTabs(p: ComponentProps<typeof Tabs>) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    // told once at the start and at each new width
    const seen = new ResizeObserver(() => el.querySelector("[aria-current], [aria-selected=true]")?.scrollIntoView({ inline: "center", block: "nearest" }));
    seen.observe(el);
    return () => seen.disconnect();
  }, [p.value]);
  return <div ref={box} className="new-tabs"><Tabs {...p} tabs={p.tabs.map((t) => ({ ...t, count: t.count || undefined }))} /></div>;
}
