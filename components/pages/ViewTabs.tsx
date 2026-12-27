"use client";

import type { ComponentProps } from "react";
import { Tabs } from "hadi-ui";

/** The views of a page; a count stands only where something waits, so 0 is not written. */
export function ViewTabs(p: ComponentProps<typeof Tabs>) {
  return <div className="new-tabs"><Tabs {...p} tabs={p.tabs.map((t) => ({ ...t, count: t.count || undefined }))} /></div>;
}
