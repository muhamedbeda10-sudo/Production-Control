"use client";

import Link from "next/link";
import { useCanSee } from "@/components/TabAccess";
import { useCarryLine } from "@/components/LineContext";
import { Layers, List, Package, PaintBucket } from "lucide-react";
import type { View, ViewIcon } from "@/components/ViewTabs";

const VIEW_ICON: Record<ViewIcon, typeof List> = {
  entries: List, byMaterial: Layers, items: Package, powder: PaintBucket,
};

/** The tab's OTHER views. The one on screen is not offered — the page's
 *  title already says where you are — so the switch is only ever a way out. */
export function ViewTabsNav({ views: all, current, label }: { views: View[]; current: string; label: string }) {
  // a view is "current" by its path — or, where a tab's views share one path
  // and differ by ?view=, by its whole href
  const canSee = useCanSee();
  const carry = useCarryLine(); // the line on screen rides along to the next view
  const views = all.filter((v) => canSee(v.href)); // a view switched off for this account is not offered
  const exact = views.some((v) => v.href === current);
  const isCurrent = (v: View) => (exact ? v.href === current : v.href.split("?")[0] === current);
  const others = views.filter((v) => !isCurrent(v));
  if (others.length === 0) return null;
  return (
    <nav className="seg" aria-label={label}>
      {others.map((v) => {
        const Icon = VIEW_ICON[v.icon];
        return (
          <Link key={v.href} href={carry(v.href)} className="seg-icon" title={v.title ? `${v.label} — ${v.title}` : v.label} aria-label={v.label}>
            <Icon size={16} aria-hidden />
          </Link>
        );
      })}
    </nav>
  );
}

