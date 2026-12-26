"use client";

import { ALargeSmall, BookOpen, ClipboardList, Copy, FileText, Footprints, History, Map as MapIcon, MessageSquareText, Search, Waypoints, ExternalLink } from "lucide-react";
import { ActionRing, useToast, type RingItem, type RingOf } from "hadi-ui";
import { NAV_ICON } from "@/components/NavBits";
import { ringOfRow } from "@/components/pages/helpers";
import type { NavPage } from "@/lib/domain/appNav";

const SIZE = 18;
/** The order or BoM a row leads to, by its link to that page. */
const linkOf = (row: Element | null) => row?.querySelector<HTMLAnchorElement>('a[href^="/trace?"]') ?? null;

/** The round menu (#1319): on a row that names an order, what is done to an order; on a recorded row what its page offers;
 *  elsewhere the pages and the frame's own helpers. Nothing stands in it that has no place on a page. */
export default function Ring({ onGo, pages, name, go, onSearch, onStory, onRound, onSize }: { /** Goes to an address, asking first where typed work would be lost. */ onGo: (href: string) => void; pages: NavPage[]; /** Of the page on screen. */ name: string; go: (p: NavPage) => string; onSearch: () => void; onStory: (() => void) | null; onRound: () => void; onSize: () => void }) {
  const toast = useToast();

  const ofOrder = (address: URLSearchParams, mark: Element | null, open: boolean): RingOf => {
    const mo = address.get("mo"), name = mo || address.get("bom") || "", one = mo ? undefined : "Only one order has this, not a BoM";
    const to = (change: Record<string, string>) => () => { const q = new URLSearchParams(address); for (const k of ["show", "as", "side"]) q.delete(k); for (const [k, v] of Object.entries(change)) q.set(k, v); onGo(`/trace?${q}`); };
    const copy = async () => { try { await navigator.clipboard.writeText(name); toast(`${name} copied`); } catch { toast("The browser refused the copy. Allow the clipboard for this site and try again"); } };
    return { kind: mo ? "Order" : "BoM", name, mark, items: [
      { id: "open", label: "Open", icon: <ExternalLink size={SIZE} />, says: "What is left of it and what holds it", off: open ? "It is open" : undefined, run: to({}) },
      { id: "map", label: "As a map", icon: <Waypoints size={SIZE} />, says: "What finishes it, drawn from the station to the order", run: to({ as: "map" }) },
      { id: "papers", label: "Papers", icon: <FileText size={SIZE} />, says: "Every paper counted on it", run: to({ show: "papers" }) },
      { id: "plan", label: "Plan rows", icon: <ClipboardList size={SIZE} />, says: "The rows the plans wrote for it", run: to({ show: "plan" }) },
      { id: "parts", label: "Parts map", icon: <MapIcon size={SIZE} />, says: "The parts of its unit", run: to({ show: "map" }) },
      { id: "why", label: "Why late", icon: <MessageSquareText size={SIZE} />, says: "Opens its reason, where it is late", off: one, run: to({ side: "reason" }) },
      { id: "history", label: "History", icon: <History size={SIZE} />, says: "Who changed it and its records", off: one, run: to({ side: "history" }) },
      { id: "copy", label: "Copy number", icon: <Copy size={SIZE} />, says: "Its number, for a message or a search", run: () => void copy() },
    ] };
  };
  const ofPage = (): RingOf => ({ kind: "Page", name, items: [
    ...pages.map((p): RingItem => { const Icon = NAV_ICON[p.icon]; return { id: p.id, label: p.label, icon: <Icon size={SIZE} />, says: p.title, off: p.on ? "It is open" : undefined, run: () => onGo(go(p)) }; }),
    { id: "search", label: "Search", icon: <Search size={SIZE} />, says: "Find an order, a BoM or a page", run: onSearch },
    { id: "story", label: "Its story", icon: <BookOpen size={SIZE} />, says: "What this page says today, in four parts", off: onStory ? undefined : "This view has no story", run: onStory ?? undefined },
    { id: "round", label: "Day's round", icon: <Footprints size={SIZE} />, says: "The day's pages, one after the other", run: onRound },
    { id: "size", label: "Size", icon: <ALargeSmall size={SIZE} />, says: "How large the words and rows are", run: onSize },
  ] });

  const find = (at: Element | null): RingOf => {
    const row = at?.closest("tr,li,[data-key]") ?? null, own = row && ringOfRow(row);
    if (own) return own;
    const link = linkOf(row);
    if (link) return ofOrder(new URL(link.href).searchParams, row, false);
    if (location.pathname === "/trace" && at?.closest(".new-order-main")) return ofOrder(new URLSearchParams(location.search), null, true);
    return ofPage();
  };
  return <ActionRing find={find} />;
}
