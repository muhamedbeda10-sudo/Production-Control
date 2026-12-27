"use client";

import { useEffect, useRef, type ComponentProps } from "react";
import { Tabs } from "hadi-ui";

/** The views of a page; a count stands only where something waits, so 0 is not written. On a phone they stand on one line wider than the screen: the one shown is brought into sight. */
export function ViewTabs(p: ComponentProps<typeof Tabs>) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.querySelector("[aria-current], [aria-selected=true]")?.scrollIntoView({ inline: "center", block: "nearest" }); }, [p.value]);
  return <div ref={box} className="new-tabs"><Tabs {...p} tabs={p.tabs.map((t) => ({ ...t, count: t.count || undefined }))} /></div>;
}
