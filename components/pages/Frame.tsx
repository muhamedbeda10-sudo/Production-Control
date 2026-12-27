"use client";

import { Component, createContext, useContext, useEffect, useState, useTransition, type ReactNode } from "react";
import { createPortal } from "react-dom";
import dynamic from "next/dynamic";
import { PageLink } from "@/components/pages/PageLink";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ALargeSmall, Download, LogOut, MessageSquareQuote, MonitorX, Moon, Sun } from "lucide-react";
import { AppShell, Banner, Button, CommandPalette, HadiProvider, IconButton, Menu, ToastProvider, useHadi, useConfirm, useMedia, useToast, type Command, type MenuEntry, type NavItem } from "hadi-ui";
import { useCarryLine } from "@/components/LineContext";
import { AtcLogo, AtcOpens } from "@/components/pages/AtcLogo";
import { keptStore } from "@/components/pages/keptStore";
import { NAV_ICON, NavSign } from "@/components/NavBits";
import { useCanSee } from "@/components/TabAccess";
import { useAhead } from "@/components/pages/useAhead";
import { useKeepPlace } from "@/components/pages/useKeepPlace";
import { closeLook } from "@/components/pages/panel/lookStore";
import { CardListsProvider } from "@/components/pages/look/pieces";
import type { CardsHeld } from "@/lib/domain/cardPieces";
import { useLookPress } from "@/components/pages/panel/useLookPress";
import { useLeave } from "@/components/pages/useLinksAsk";
import { useNewVersion } from "@/components/newVersion";
import { useNavCounts } from "@/components/navCounts";
import { keepTheme, useThemeChoice } from "@/components/themeChoice";
import { appNav, navHere, type NavPage } from "@/lib/domain/appNav";
import { carryPeriod } from "@/lib/domain/filterCarry";
import { besideOf, bare, lookOf, onDayOf } from "@/lib/domain/panel";
import type { SearchAccess, SearchCode, SearchOrder } from "@/lib/domain/globalSearch";
import { CARDS_KEY, cardsShown, NEW_PREFIX, sizesOf, type ChosenSizes } from "@/lib/domain/userPrefs";
import type { ThemeChoice } from "@/lib/domain/theme";
import { installApp, useInstallWay } from "@/components/installApp";
import { signOut, signOutEverywhere } from "@/lib/signOut";

// The frame of every page (ADR 0140): the pages at the side, each a model with its word and what waits there, then
// Setup and the account at its foot; the day of the page on screen (DayPick) and the search in the corner
// of the page's first line. The menu is the app's own (lib/domain/appNav.ts).

const ICON = 18;
// The frame holds the page, so a part of it that does not come (a release went out under an open page) must not take the
// page and the words typed on it down: the cards and the ring stay away, the assistant and
// the size of the words say to reload.
const Nothing = () => null;
const Explains = dynamic(() => import("@/components/pages/Explains").then((m) => m.default).catch(() => Nothing), { ssr: false });
const AssistantOpen = dynamic(() => import("@/components/pages/assistant/AssistantOpen").then((m) => m.default).catch(() => Nothing), { ssr: false });
const AssistantPanel = dynamic(() => import("@/components/pages/assistant/AssistantPanel").then((m) => m.default).catch(() => PartMissing), { ssr: false });
const Ring = dynamic(() => import("@/components/pages/Ring").then((m) => m.default).catch(() => Nothing), { ssr: false });
const RingButton = dynamic(() => import("@/components/pages/Ring").then((m) => m.RingButton).catch(() => Nothing), { ssr: false, loading: () => <i aria-hidden style={{ inlineSize: 32, blockSize: 32 }} /> });
const LookPanel = dynamic(() => import("@/components/pages/panel/LookPanel").then((m) => m.default).catch(() => PartMissing), { ssr: false, loading: () => <div className="thing-host" /> });
const SizeChoice = dynamic(() => import("@/components/pages/SizeChoice").then((m) => m.default).catch(() => PartMissing), { ssr: false });

/** A fault in drawing a part of the frame takes that part away, and never the page with what is typed on it. */
class Apart extends Component<{ children: ReactNode; instead?: ReactNode }, { fault: boolean }> {
  state = { fault: false };
  static getDerivedStateFromError() { return { fault: true }; }
  render() { return this.state.fault ? this.props.instead ?? null : this.props.children; }
}

function PartMissing({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  useEffect(() => { toast("This did not open. Save what you typed, then reload the page."); onClose(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

/** It reads and answers; nothing it is asked for is done yet (ADR 0142, the first release). */
const WORDS = { askAbout: "Ask about anything in the app: this page, an order, a figure and why it is so.", newMacro: "New macro" };

const TopSlot = createContext<HTMLElement | null>(null);
/** How high the bar of a narrow window is, which wraps by the page: an open side panel stands under it (pages.css, #1379). */
function useBarSize(narrow: boolean) {
  useEffect(() => {
    const bar = narrow && document.querySelector<HTMLElement>(".hd-smallbar"), root = document.documentElement;
    if (!bar) return;
    const seen = new ResizeObserver(() => root.style.setProperty("--bar-size", `${bar.offsetHeight}px`));
    seen.observe(bar);
    return () => { seen.disconnect(); root.style.removeProperty("--bar-size"); };
  }, [narrow]);
}

/** What the page on screen puts in the top bar: its day and shift. */
export function InTop({ children }: { children: ReactNode }) {
  const slot = useContext(TopSlot);
  return slot && createPortal(children, slot);
}

export interface FrameUser { id: number; name: string; isAdmin: boolean; isOwner: boolean; /** May ask the assistant, and it is connected. */ asks: boolean }

export function Frame({ user, theme, opens, kept, cards, children }: { user: FrameUser; theme: ThemeChoice | null; /** The first page of a visit. */ opens: boolean; /** What the person set on these pages before. */ kept: { key: string; value: string }[]; /** What the cards hold, where it was changed. */ cards: CardsHeld; children: ReactNode }) {
  const [store] = useState(() => keptStore(kept)); // one for the visit: another one is read again
  const [sizes, setSizes] = useState(() => sizesOf(store.read("sizes")));
  const keepSizes = (next: ChosenSizes) => { setSizes(next); store.write("sizes", next); };
  // turned by the person here, or for them by the assistant: then the page's next read brings it, unless a turn made here is still on its way
  const [read, setRead] = useState(kept), [hover, setHover] = useState(() => cardsShown(store.read(CARDS_KEY)));
  if (kept !== read) { setRead(kept); if (!store.waits(CARDS_KEY)) setHover(kept.find((p) => p.key === `${NEW_PREFIX}${CARDS_KEY}`)?.value !== "false"); }
  useEffect(() => store.take(kept), [store, kept]);
  const keepHover = (on: boolean) => { setHover(on); store.write(CARDS_KEY, on); };
  return (
    <HadiProvider fullPage strings={WORDS} store={store} density={sizes.density} textSize={sizes.text} locale="en-GB" theme={useThemeChoice(theme)} link={PageLink}>
      <ToastProvider><CardListsProvider value={cards}><Shell user={user} read={kept} sizes={sizes} onSizes={keepSizes} hover={hover} onHover={keepHover}>{children}</Shell></CardListsProvider></ToastProvider>
      {opens && <AtcOpens />}
    </HadiProvider>
  );
}

function Shell({ user, read, sizes, onSizes, hover, onHover, children }: { user: FrameUser; /** New each time the server gives the frame. */ read: unknown; sizes: ChosenSizes; onSizes: (s: ChosenSizes) => void; /** The cards open over what the mouse rests on (#1380). */ hover: boolean; onHover: (on: boolean) => void; children: ReactNode }) {
  const pathname = usePathname(), query = useSearchParams().toString();
  const canSee = useCanSee(), counts = useNavCounts(), carryLine = useCarryLine(), version = useNewVersion(), phone = useMedia("(max-width: 1023px)");
  const [leave, asks] = useLeave();
  useKeepPlace();
  useBarSize(phone);
  useLookPress();
  useAhead(read);
  // what is open beside the page, unless the page is itself where it stands
  const look = lookOf(query), beside = look && besideOf(bare(`${pathname}?${query}`), look.href) ? look : null;
  const [slot, setSlot] = useState<HTMLElement | null>(null), [finding, setFinding] = useState(false), [sizing, setSizing] = useState(false), [asking, setAsking] = useState(false), [macros, setMacros] = useState<Command[]>([]);
  const closeAsking = () => setAsking(false);
  const nav = appNav({ canSee, isAdmin: user.isAdmin, isOwner: user.isOwner }, { pathname: pathname, search: query });
  // a link takes the day or period picked along, and the line on screen where the page reads one
  const go = (p: NavPage) => carryPeriod(p.allLines ? p.href : carryLine(p.href), query);
  const waits: Record<string, number | undefined> = { orders: counts.late, today: counts.missing };
  const items = nav.pages.map((p): NavItem => {
    // how many wait, in a badge on the page's sign; its row has no room for the word beside it
    const count = waits[p.id];
    return { href: go(p), label: p.label, icon: <NavSign page={p.id} />, current: p.on, count: p.id in waits ? count ?? null : undefined };
  });
  const here = navHere(nav);
  // the BoM is read first, then the order (Beda 27-12); an order's `sub` begins with its BoM
  const labelOf = (h: { title: string; sub: string }, bom?: string) => [...(bom ? [bom] : []), h.title, bom ? h.sub.slice(bom.length + 3) : h.sub].filter(Boolean).join(" · ");
  const pages: Command[] = nav.search.map((p) => ({ id: `page|${p.href}`, label: p.label, group: "Pages", words: `${p.group ?? ""} ${p.also ?? ""}`, run: () => leave(p.href) }));
  const find = async (text: string): Promise<Command[]> => {
    // its code comes with the first word looked for (docs/performance.md 3)
    const { SEARCH_MIN, searchHits } = await import("@/lib/domain/globalSearch");
    if (text.trim().length < SEARCH_MIN) return [];
    const r = await fetch(`/api/search?q=${encodeURIComponent(text.trim())}`);
    if (!r.ok) throw new Error("The search did not answer. Try again.");
    const d = (await r.json()) as { orders?: SearchOrder[]; codes?: SearchCode[]; can?: SearchAccess };
    return searchHits([], d.orders ?? [], d.codes ?? [], text, d.can ?? {})
      .map((h) => ({ id: h.key, label: labelOf(h, d.orders?.find((o) => h.kind === "order" && o.mo === h.title)?.bom?.trim()), group: h.kind === "bom" ? "BoMs" : "Orders", words: text, run: () => leave(h.also.find((t) => t.to === "trace")?.href ?? h.href) }));
  };

  const toast = useToast();
  const turnCards = () => { onHover(!hover); toast(hover ? "The cards are off. A press still opens the side panel" : "The cards are on: rest the mouse on anything"); };
  const foot = <Foot links={nav.setup.map((p) => ({ ...p, href: carryPeriod(p.href, query) }))} name={user.name} phone={phone} onSize={() => setSizing(true)} cards={hover} onCards={turnCards} />;

  return (
    <AppShell
      nav="side" menu="always-narrow" top="corner" bottomBar title={here?.label ?? "ATC"} items={items}
      brand={<PageLink href="/" className="new-brand" aria-label="ATC, home"><AtcLogo size={20} /></PageLink>}
      start={<div ref={setSlot} className="new-top" />}
      onSearch={() => setFinding(true)} searchWords="Find a BoM or MO"
      // a phone has no foot of the menu, so Setup stands in its bar
      foot={!phone && <><RingButton label="Actions: also the mouse's wheel, or Ctrl and ." />{foot}</>} notifications={phone && <><RingButton label="Actions" />{foot}</>}
      assistant={user.asks && <Apart><AssistantOpen open={asking} onOpen={setAsking} /></Apart>}
      panel={user.asks && asking && <Apart instead={<PartMissing onClose={closeAsking} />}><AssistantPanel page={here?.label ?? "This page"} onClose={closeAsking} /></Apart>}
      banner={version && <Banner kind="update" action={<><Button onClick={version.reload}>Reload now</Button><Button variant="quiet" onClick={version.later}>Later</Button></>} />}
    >
      <TopSlot.Provider value={slot}>{children}</TopSlot.Provider>
      {beside && <Apart key={beside.thing.kind} instead={<PartMissing onClose={closeLook} />}><LookPanel href={onDayOf(beside.href, query)} thing={beside.thing} onClose={closeLook} /></Apart>}
      {asks}
      {hover && <Explains />}
      <Ring onGo={leave} pages={nav.pages} name={here?.label ?? nav.setup.find((l) => l.on)?.label ?? "ATC"} go={go} onSearch={() => setFinding(true)} onSize={() => setSizing(true)} cards={hover} onCards={turnCards} onMacros={setMacros} />
      {sizing && <SizeChoice value={sizes} onChange={onSizes} onClose={() => setSizing(false)} />}
      <CommandPalette open={finding} onOpen={setFinding} commands={macros.length ? [...pages, ...macros] : pages} find={find} />
    </AppShell>
  );
}

/** The person's two letters on the account's button. */
const letters = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "?";

/** Setup's pages and the account: two buttons at the foot of the menu, one menu in a phone's bar, which has room for one. */
function Foot({ links, name, phone, onSize, cards, onCards }: { links: NavPage[]; name: string; phone: boolean; onSize: () => void; cards: boolean; onCards: () => void }) {
  const router = useRouter(), { theme } = useHadi(), [leaving, leave] = useTransition(), install = useInstallWay(), toast = useToast(), [confirm, dialog] = useConfirm();
  const everywhere = async () => { if (await confirm({ title: "Sign out on every device?", body: "This one too. Work typed and not saved on any of them is lost.", confirm: "Sign out everywhere", danger: true })) leave(() => signOutEverywhere()); };
  const setup = links.map((l): MenuEntry => {
    const Icon = NAV_ICON[l.icon];
    return { label: l.label, icon: <Icon size={ICON} aria-hidden />, onSelect: () => router.push(l.href) };
  });
  const account: MenuEntry[] = [
    theme === "dark"
      ? { label: "Switch to light", icon: <Sun size={ICON} aria-hidden />, onSelect: () => keepTheme("light") }
      : { label: "Switch to dark", icon: <Moon size={ICON} aria-hidden />, onSelect: () => keepTheme("dark") },
    { label: "Size of words and rows", icon: <ALargeSmall size={ICON} aria-hidden />, onSelect: onSize },
    { label: "Explain what I point at", icon: <MessageSquareQuote size={ICON} aria-hidden />, keys: cards ? "✓" : "off", onSelect: onCards },
    ...(install ? [{ label: "Install the app", icon: <Download size={ICON} aria-hidden />, onSelect: () => (install === "prompt" ? void installApp() : toast("In Safari press Share, then Add to Home Screen")) }] : []),
    { label: `Sign out ${name}`, icon: <LogOut size={ICON} aria-hidden />, disabled: leaving, onSelect: () => leave(() => signOut()) },
    { label: "Sign out on every device", icon: <MonitorX size={ICON} aria-hidden />, disabled: leaving, onSelect: () => void everywhere() },
  ];
  if (phone) return <>{dialog}<Menu align="end" items={setup.length ? [...setup, "line", ...account] : account} trigger={<IconButton label="Setup and account" tip={false} icon={<NavSign page="setup" />} className="new-setup" data-here={links.some((l) => l.on) || undefined} />} /></>;
  return (
    <>
      {dialog}
      {setup.length > 0 && <Menu items={setup} trigger={<button type="button" className="new-setup-open" data-here={links.some((l) => l.on) || undefined}><NavSign page="setup" />Setup</button>} />}
      <Menu items={account} trigger={<IconButton label={`Account: ${name}`} tip={false} icon={<b aria-hidden>{letters(name)}</b>} className="new-account" />} />
    </>
  );
}
