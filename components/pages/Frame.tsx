"use client";

import { createContext, useCallback, useContext, useState, useTransition, type ReactNode } from "react";
import { createPortal } from "react-dom";
import dynamic from "next/dynamic";
import NextLink from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ALargeSmall, Download, LogOut, MonitorX, Moon, Sun } from "lucide-react";
import { AppShell, Banner, Button, CommandPalette, HadiProvider, IconButton, Menu, ToastProvider, useHadi, useConfirm, useMedia, useToast, RingButton, Sign, StoryButton, type Command, type MenuEntry, type NavItem } from "hadi-ui";
import { useCarryLine } from "@/components/LineContext";
import { keptStore } from "@/components/pages/keptStore";
import { NAV_ICON, NAV_SIGN } from "@/components/NavBits";
import { useCanSee } from "@/components/TabAccess";
import { setRound, useRound, useTold } from "@/components/pages/helpers";
import { useKeepPlace } from "@/components/pages/useKeepPlace";
import { useLeave } from "@/components/pages/useLinksAsk";
import { useNewVersion } from "@/components/newVersion";
import { useNavCounts } from "@/components/navCounts";
import { keepTheme, useThemeChoice } from "@/components/themeChoice";
import { appNav, DAY_ROUND, MORE, navHere, PHONE_BAR, type NavPage } from "@/lib/domain/appNav";
import { carryPeriod } from "@/lib/domain/filterCarry";
import { SEARCH_MIN, searchHits, type SearchAccess, type SearchCode, type SearchOrder } from "@/lib/domain/globalSearch";
import { sizesOf, type ChosenSizes } from "@/lib/domain/userPrefs";
import type { ThemeChoice } from "@/lib/domain/theme";
import { installApp, useInstallWay } from "@/components/installApp";
import { signOut, signOutEverywhere } from "@/lib/signOut";

// The frame of every page (ADR 0139): the pages at the side, each a model with its word and what waits there, then
// Setup and the account at its foot; the day and the shift of the page on screen (DayShift) and the search in the corner
// of the page's first line. The menu is the app's own (lib/domain/appNav.ts).

const ICON = 18;
const Explains = dynamic(() => import("@/components/pages/Explains"), { ssr: false });
const PageStoryView = dynamic(() => import("@/components/pages/PageStoryView"), { ssr: false });
const DayRound = dynamic(() => import("@/components/pages/DayRound"), { ssr: false });
const Ring = dynamic(() => import("@/components/pages/Ring"), { ssr: false });
const SizeChoice = dynamic(() => import("@/components/pages/SizeChoice"), { ssr: false });

const TopSlot = createContext<HTMLElement | null>(null);
/** What the page on screen puts in the top bar: its day and shift. */
export function InTop({ children }: { children: ReactNode }) {
  const slot = useContext(TopSlot);
  return slot && createPortal(children, slot);
}

/** Where the day and shift stand. The shell draws that place at the head of the page's own bar, else in the corner, and for
 *  a moment in both: the one that stays is taken. */
function useSlot() {
  const [there, setThere] = useState<readonly HTMLElement[]>([]);
  const open = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    setThere((was) => [...was, el]);
    return () => setThere((was) => was.filter((x) => x !== el));
  }, []);
  return [there.at(-1) ?? null, open] as const;
}

export interface FrameUser { id: number; name: string; isAdmin: boolean; isOwner: boolean }

export function Frame({ user, theme, kept, children }: { user: FrameUser; theme: ThemeChoice | null; /** What the person set on these pages before. */ kept: { key: string; value: string }[]; children: ReactNode }) {
  const [store] = useState(() => keptStore(kept)); // one for the visit: another one is read again
  const [sizes, setSizes] = useState(() => sizesOf(store.read("sizes")));
  const keepSizes = (next: ChosenSizes) => { setSizes(next); store.write("sizes", next); };
  return (
    <HadiProvider fullPage store={store} density={sizes.density} textSize={sizes.text} locale="en-GB" theme={useThemeChoice(theme)} link={NextLink}>
      <ToastProvider><Shell user={user} sizes={sizes} onSizes={keepSizes}>{children}</Shell></ToastProvider>
    </HadiProvider>
  );
}

function Shell({ user, sizes, onSizes, children }: { user: FrameUser; sizes: ChosenSizes; onSizes: (s: ChosenSizes) => void; children: ReactNode }) {
  const pathname = usePathname(), query = useSearchParams().toString(), router = useRouter();
  const canSee = useCanSee(), counts = useNavCounts(), carryLine = useCarryLine(), version = useNewVersion(), phone = useMedia("(max-width: 1023px)");
  const [leave, asks] = useLeave();
  useKeepPlace();
  const [slot, openSlot] = useSlot(), [finding, setFinding] = useState(false), [sizing, setSizing] = useState(false);
  const nav = appNav({ canSee, isAdmin: user.isAdmin, isOwner: user.isOwner }, { pathname: pathname, search: query });
  // a link takes the day or period picked along, and the line on screen where the page reads one
  const go = (p: NavPage) => carryPeriod(p.allLines ? p.href : carryLine(p.href), query);
  const waits: Record<string, number | undefined> = { orders: counts.late, records: counts.missing, handover: counts.toGive };
  const every = nav.pages.map((p): NavItem & { id: string } => {
    // how many wait, in a badge on the page's sign; its row has no room for the word beside it
    const count = waits[p.id];
    return { id: p.id, href: go(p), label: p.label, icon: <Sign name={NAV_SIGN[p.id]} />, current: p.on, count: p.id in waits ? count ?? null : undefined };
  });
  const here = navHere(nav);
  // a phone's bar has room for five: the rest of the pages wait behind More, and so do their counts
  const inBar = every.filter((i) => PHONE_BAR.includes(i.id)), rest = every.filter((i) => !inBar.includes(i)), known = rest.flatMap((i) => i.count ?? []);
  const items: NavItem[] = !phone ? every : [...inBar, { href: carryPeriod(MORE, query), label: "More", icon: <Sign name="dial" />, current: pathname === MORE || !!here && !PHONE_BAR.includes(here.id), count: known.length ? known.reduce((n, c) => n + c, 0) : undefined }];
  const told = useTold(), round = useRound();
  // the story stays open on its own page, and over to the next one while that comes in
  const [telling, setTelling] = useState<{ page: string; from: string | null } | null>(null), address = `${pathname}?${query}`;
  const mine = told && told.page === here?.id ? told : null;
  if (telling && telling.from === null && telling.page === mine?.page) setTelling({ ...telling, from: address });
  else if (telling?.from && telling.from !== address) setTelling(null);
  const chapter = nav.pages.findIndex((p) => p.id === telling?.page), after = chapter < 0 ? undefined : nav.pages[chapter + 1];
  const steps = DAY_ROUND.filter((s) => nav.pages.some((p) => p.id === s.page));
  const step = (at: number) => { if (!steps[at]) setRound(null); else leave(carryPeriod(steps[at].href, query), () => setRound(at)); };
  const pages: Command[] = nav.search.map((p) => ({ id: `page|${p.href}`, label: p.label, group: "Pages", words: `${p.group ?? ""} ${p.also ?? ""}`, run: () => router.push(p.href) }));
  const find = async (text: string): Promise<Command[]> => {
    if (text.trim().length < SEARCH_MIN) return [];
    const r = await fetch(`/api/search?q=${encodeURIComponent(text.trim())}`);
    if (!r.ok) throw new Error("The search did not answer. Try again.");
    const d = (await r.json()) as { orders?: SearchOrder[]; codes?: SearchCode[]; can?: SearchAccess };
    return searchHits([], d.orders ?? [], d.codes ?? [], text, d.can ?? {})
      .map((h) => ({ id: h.key, label: h.sub ? `${h.title} · ${h.sub}` : h.title, group: h.kind === "bom" ? "BoMs" : "Orders", words: text, run: () => router.push(h.href) }));
  };

  const foot = <Foot links={nav.setup.map((p) => ({ ...p, href: carryPeriod(p.href, query) }))} name={user.name} phone={phone} onSize={() => setSizing(true)} />;

  return (
    <AppShell
      nav="side" menu="always-narrow" top="corner" bottomBar title={here?.label ?? (pathname === MORE ? "More" : "ATC")} items={items}
      brand={<NextLink href="/" className="new-brand" aria-label="ATC, home">ATC</NextLink>}
      start={<div ref={openSlot} className="new-top" />}
      onSearch={() => setFinding(true)} searchWords="Find an MO or BoM"
      story={mine && <StoryButton open={!!telling} onOpen={() => setTelling({ page: mine.page, from: address })} />}
      // a phone has no foot of the menu, so Setup stands in its bar
      foot={!phone && <><RingButton label="Actions: also the mouse's wheel, or Ctrl and ." />{foot}</>} notifications={phone && <><RingButton label="Actions" />{foot}</>}
      banner={version && <Banner kind="update" action={<><Button onClick={version.reload}>Reload now</Button><Button variant="quiet" onClick={version.later}>Later</Button></>} />}
    >
      <TopSlot.Provider value={slot}>{children}</TopSlot.Provider>
      {asks}
      <Explains />
      <Ring onGo={leave} pages={nav.pages} name={here?.label ?? "ATC"} go={go} onSearch={() => setFinding(true)} onStory={mine && (() => setTelling({ page: mine.page, from: address }))} onRound={() => step(0)} onSize={() => setSizing(true)} />
      {telling && chapter >= 0 && <PageStoryView key={telling.page} told={mine?.page === telling.page ? mine : null} name={nav.pages[chapter].label} sign={NAV_SIGN[telling.page]} chapter={{ n: chapter + 1, of: nav.pages.length }} next={after && { page: after.label, onGo: () => leave(go(after), () => setTelling({ page: after.id, from: null })) }} onGo={leave} onClose={() => setTelling(null)} />}
      {round !== null && steps[round] && <DayRound steps={steps} at={round} onStep={step} onStop={() => setRound(null)} />}
      {sizing && <SizeChoice value={sizes} onChange={onSizes} onClose={() => setSizing(false)} />}
      <CommandPalette open={finding} onOpen={setFinding} commands={pages} find={find} />
    </AppShell>
  );
}

/** The person's two letters on the account's button. */
const letters = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "?";

/** Setup's pages and the account: two buttons at the foot of the menu, one menu in a phone's bar, which has room for one. */
function Foot({ links, name, phone, onSize }: { links: NavPage[]; name: string; phone: boolean; onSize: () => void }) {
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
    ...(install ? [{ label: "Install the app", icon: <Download size={ICON} aria-hidden />, onSelect: () => (install === "prompt" ? void installApp() : toast("In Safari press Share, then Add to Home Screen")) }] : []),
    { label: `Sign out ${name}`, icon: <LogOut size={ICON} aria-hidden />, disabled: leaving, onSelect: () => leave(() => signOut()) },
    { label: "Sign out on every device", icon: <MonitorX size={ICON} aria-hidden />, disabled: leaving, onSelect: () => void everywhere() },
  ];
  if (phone) return <>{dialog}<Menu align="end" items={setup.length ? [...setup, "line", ...account] : account} trigger={<IconButton label="Setup and account" tip={false} icon={<Sign name="dial" />} className="new-setup" />} /></>;
  return (
    <>
      {dialog}
      {setup.length > 0 && <Menu items={setup} trigger={<button type="button" className="new-setup-open" data-here={links.some((l) => l.on) || undefined}><Sign name="dial" />Setup</button>} />}
      <Menu items={account} trigger={<IconButton label={`Account: ${name}`} tip={false} icon={<b aria-hidden>{letters(name)}</b>} className="new-account" />} />
    </>
  );
}
