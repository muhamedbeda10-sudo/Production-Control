"use client";

import { usePathname } from "next/navigation";
import { useCanSee } from "@/components/TabAccess";
import { NAV_ICON } from "@/components/NavBits";
import { Segmented, type SegOption } from "@/components/primitives";
import type { EntryFace } from "@/lib/domain/appNav";

/** The switch between the screens of a menu entry that holds two (lib/domain/appNav ENTRY_FACES: the Log and
 *  Machine output, Closing's Waiting and Closed), at the start of the page's bar. Every screen the account sees is
 *  offered, the one on screen lit; with one left there is nothing to switch. `here`: the screen on view has tabs of its
 *  own (the Log's Production / Extra work): they stand in its place, so the page keeps ONE row of tabs (Beda 15-12). */
export function ViewTabs({ faces, label, here }: {
  faces: readonly EntryFace[];
  label: string;
  here?: { value: string; options: readonly SegOption<string>[]; onChange: (v: string) => void };
}) {
  const pathname = usePathname();
  const canSee = useCanSee();
  const seen = faces.filter((f) => canSee(f.href));
  if (seen.length < 2 && !here) return null;
  const options = seen.flatMap((f): SegOption<string>[] => {
    if (here && f.href === pathname) return [...here.options];
    const Icon = NAV_ICON[f.icon];
    return [{ value: f.href, label: f.label, title: `${f.label} — ${f.title}`, icon: <Icon size={15} aria-hidden />, word: f.label, href: f.href }];
  });
  return (
    <Segmented tabs label={label} value={here ? here.value : seen.find((f) => f.href === pathname)?.href ?? null} onChange={here?.onChange} options={options} />
  );
}
