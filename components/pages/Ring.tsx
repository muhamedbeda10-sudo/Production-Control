"use client";

import { ALargeSmall, ClipboardList, Copy, FileText, History, Map as MapIcon, MessageSquareQuote, MessageSquareText, Network, Search, Workflow, ExternalLink } from "lucide-react";
import { ActionRing, type Command, type RingItem, type RingOf } from "hadi-ui";
import { NAV_ICON } from "@/components/NavBits";
import { useCanSee } from "@/components/TabAccess";
import { useCopy } from "@/components/pages/useCopy";
import { ringOfRow } from "@/components/pages/rowRing";
import { useMacros } from "@/components/pages/macros/useMacros";
import type { NavPage } from "@/lib/domain/appNav";

export { RingButton } from "hadi-ui"; // its button in the frame comes with it, after the page

const SIZE = 18;
/** The order or BoM a row leads to, by its link to that page. */
const linkOf = (row: Element | null) => row?.querySelector<HTMLAnchorElement>('a[href^="/trace?"]') ?? null;

/** The round menu (#1331): on a row that names an order, what is done to an order; on a machine's or a recorded row what
 *  its page offers;
 *  elsewhere the pages, the macros (#1367) and the frame's own helpers. Nothing stands in it that has no place on a page. */
export default function Ring({ onGo, pages, name, go, onSearch, onSize, cards, onCards, onMacros }: { /** The cards on hover: on or off, and the turn of it. */ cards: boolean; onCards: () => void; /** Goes to an address, or does what leads away, asking first where typed work would be lost. */ onGo: (to: string | (() => void)) => void; /** The macros, for the search. */ onMacros: (all: Command[]) => void; pages: NavPage[]; /** Of the page on screen. */ name: string; go: (p: NavPage) => string; onSearch: () => void; onSize: () => void }) {
  const copy = useCopy(), closed = useCanSee()("/trace") ? undefined : "Your account does not open an order's page";
  const macros = useMacros({ onGo, onMacros });

  const ofOrder = (address: URLSearchParams, mark: Element | null, open: boolean): RingOf => {
    const mo = address.get("mo"), name = mo || address.get("bom") || "", one = closed ?? (mo ? undefined : "Only one order has this, not a BoM");
    const to = (change: Record<string, string>) => () => { const q = new URLSearchParams(address); for (const k of ["show", "as", "side"]) q.delete(k); for (const [k, v] of Object.entries(change)) q.set(k, v); onGo(`/trace?${q}`); };
    return { kind: mo ? "Order" : "BoM", name, mark, items: [
      { id: "open", label: "Open", icon: <ExternalLink size={SIZE} />, says: "What is left of it and what holds it", off: open ? "It is open" : closed, run: to({}) },
      { id: "tree", label: "Tree", icon: <Network size={SIZE} />, says: "What it is made of, how many of each part, and where each one stands", off: closed, run: to({ as: "tree" }) },
      { id: "papers", label: "Papers", icon: <FileText size={SIZE} />, says: "Every paper counted on it", off: closed, run: to({ show: "papers" }) },
      { id: "plan", label: "Plan rows", icon: <ClipboardList size={SIZE} />, says: "The rows the plans wrote for it", off: closed, run: to({ show: "plan" }) },
      { id: "parts", label: "Parts map", icon: <MapIcon size={SIZE} />, says: "The parts of its unit", off: closed, run: to({ show: "map" }) },
      { id: "why", label: "Why late", icon: <MessageSquareText size={SIZE} />, says: "Opens its reason, where it is late", off: one, run: to({ side: "reason" }) },
      { id: "history", label: "History", icon: <History size={SIZE} />, says: "Who changed it and its records", off: one, run: to({ side: "history" }) },
      { id: "copy", label: "Copy number", icon: <Copy size={SIZE} />, says: "Its number, for a message or a search", run: () => copy(name) },
    ] };
  };
  const ofPage = (): RingOf => ({ kind: "Page", name, items: [
    ...pages.map((p): RingItem => { const Icon = NAV_ICON[p.icon]; return { id: p.id, label: p.label, icon: <Icon size={SIZE} />, says: p.title, off: p.on ? "It is open" : undefined, run: () => onGo(go(p)) }; }),
    { id: "macros", label: "Macros", icon: <Workflow size={SIZE} />, says: "Several steps in one press: the ready ones and your own", items: macros.items },
    { id: "search", label: "Search", icon: <Search size={SIZE} />, says: "Find an order, a BoM or a page", run: onSearch },
    { id: "size", label: "Size", icon: <ALargeSmall size={SIZE} />, says: "How large the words and rows are", run: onSize },
    { id: "cards", label: cards ? "Cards off" : "Cards on", icon: <MessageSquareQuote size={SIZE} />, says: cards ? "No card opens over what the mouse rests on" : "A card opens over what the mouse rests on", run: onCards },
  ] });

  const find = (at: Element | null): RingOf => {
    const row = at?.closest("tr") ?? at?.closest("li,[data-key]") ?? null, own = row && ringOfRow(row);
    if (own) return own;
    const link = linkOf(row);
    if (link) return ofOrder(new URL(link.href).searchParams, row, false);
    if (location.pathname === "/trace" && at?.closest(".new-order-main")) return ofOrder(new URLSearchParams(location.search), null, true);
    return ofPage();
  };
  return <><ActionRing find={find} />{macros.parts}</>;
}
