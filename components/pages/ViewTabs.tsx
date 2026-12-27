"use client";

import type { ComponentProps } from "react";
import { useRouter } from "next/navigation";
import { Segmented, Tabs } from "hadi-ui";
import { formatFigure } from "@/lib/domain/format";

/** The views of a page; a count stands only where something waits, so 0 is not written. */
export function ViewTabs(p: ComponentProps<typeof Tabs>) {
  return <div className="new-tabs"><Tabs {...p} tabs={p.tabs.map((t) => ({ ...t, count: t.count || undefined }))} /></div>;
}

/** The lists inside one view (the strip's `sub`): each has its own address, so a link and Back open it as it was. */
export function SubViews({ label, value, views }: { label: string; value: string; views: readonly { value: string; label: string; href: string; count?: number }[] }) {
  const router = useRouter();
  if (views.length < 2) return null;
  return <Segmented label={label} value={value} onChange={(v) => { const to = views.find((x) => x.value === v); if (to) router.push(to.href); }} options={views.map((x) => ({ value: x.value, label: x.count ? `${x.label} (${formatFigure(x.count)})` : x.label }))} />;
}
