"use client";

import { usePathname } from "next/navigation";
import { useCanSee } from "@/components/TabAccess";
import { NAV_ICON } from "@/components/NavBits";
import { Segmented } from "@/components/primitives";
import type { EntryFace } from "@/lib/domain/appNav";

/** The switch between the screens of a menu entry that holds two (lib/domain/appNav ENTRY_FACES: the Log and
 *  Machine output, Closing's Waiting and Closed), at the start of the page's bar. Every screen the account sees is
 *  offered, the one on screen lit; with one left there is nothing to switch. */
export function ViewTabs({ faces, label }: { faces: readonly EntryFace[]; label: string }) {
  const pathname = usePathname();
  const canSee = useCanSee();
  const seen = faces.filter((f) => canSee(f.href));
  if (seen.length < 2) return null;
  return (
    <Segmented tabs label={label} value={seen.find((f) => f.href === pathname)?.href ?? null} options={seen.map((f) => {
      const Icon = NAV_ICON[f.icon];
      return { value: f.href, label: f.label, title: `${f.label} — ${f.title}`, icon: <Icon size={15} aria-hidden />, word: f.label, href: f.href };
    })} />
  );
}
