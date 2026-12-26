"use client";

import { createContext, useCallback, useContext, useState, useTransition, type ReactNode } from "react";
import { createPortal } from "react-dom";
import NextLink from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Download, LogOut, MonitorX, Moon, Sun } from "lucide-react";
import { AppShell, Banner, Button, CommandPalette, HadiProvider, IconButton, Menu, ToastProvider, useHadi, useConfirm, useMedia, useToast, Sign, type SignName, type Command, type MenuEntry, type NavItem } from "hadi-ui";
import { useCarryLine } from "@/components/LineContext";
import { keptStore } from "@/components/pages/keptStore";
import { NAV_ICON, NAV_SIGN } from "@/components/NavBits";
import { useCanSee } from "@/components/TabAccess";
import { useKeepPlace } from "@/components/pages/useKeepPlace";
import { useNewVersion } from "@/components/newVersion";
import { useNavCounts } from "@/components/navCounts";
import { keepTheme, useThemeChoice } from "@/components/themeChoice";
import { appNav, navHere, type NavPage } from "@/lib/domain/appNav";
import { carryPeriod } from "@/lib/domain/filterCarry";
import { formatFigure } from "@/lib/domain/format";
import { SEARCH_MIN, searchHits, type SearchAccess, type SearchCode, type SearchOrder } from "@/lib/domain/globalSearch";
import type { ThemeChoice } from "@/lib/domain/theme";
import { installApp, useInstallWay } from "@/components/installApp";
import { signOut, signOutEverywhere } from "@/lib/signOut";

// The frame of every page: the five pages on top with what waits on each, the day and the shift of the page on screen
// (DayShift), the search and Setup. The menu is the app's own (lib/domain/appNav.ts).

const ICON = 18;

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
  return (
    <HadiProvider fullPage store={store} density="compact" locale="en-GB" theme={useThemeChoice(theme)} link={NextLink}>
      <ToastProvider><Shell user={user}>{children}</Shell></ToastProvider>
    </HadiProvider>
  );
}

function Shell({ user, children }: { user: FrameUser; children: ReactNode }) {
  const pathname = usePathname(), query = useSearchParams().toString(), router = useRouter();
  const canSee = useCanSee(), counts = useNavCounts(), carryLine = useCarryLine(), version = useNewVersion(), phone = useMedia("(max-width: 1023px)");
  useKeepPlace();
  const [slot, openSlot] = useSlot(), [finding, setFinding] = useState(false);
  const nav = appNav({ canSee, isAdmin: user.isAdmin, isOwner: user.isOwner }, { pathname: pathname, search: query });
  // a link takes the day or period picked along, and the line on screen where the page reads one
  const go = (p: NavPage) => carryPeriod(p.allLines ? p.href : carryLine(p.href), query);
  const waits: Record<string, number | undefined> = { orders: counts.late, records: counts.missing, handover: counts.toGive };
  const items = nav.pages.map((p): NavItem => {
    // how many wait, in a badge on the page's sign; its row has no room for the word beside it
    const count = waits[p.id];
    return { href: go(p), label: p.label, icon: <Sign name={NAV_SIGN[p.id]} />, current: p.on, count: p.id in waits ? count ?? null : undefined };
  });
  const here = navHere(nav);
  const pages: Command[] = nav.search.map((p) => ({ id: `page|${p.href}`, label: p.label, group: "Pages", words: `${p.group ?? ""} ${p.also ?? ""}`, run: () => router.push(p.href) }));
  const find = async (text: string): Promise<Command[]> => {
    if (text.trim().length < SEARCH_MIN) return [];
    const r = await fetch(`/api/search?q=${encodeURIComponent(text.trim())}`);
    if (!r.ok) throw new Error("The search did not answer. Try again.");
    const d = (await r.json()) as { orders?: SearchOrder[]; codes?: SearchCode[]; can?: SearchAccess };
    return searchHits([], d.orders ?? [], d.codes ?? [], text, d.can ?? {})
      .map((h) => ({ id: h.key, label: h.sub ? `${h.title} · ${h.sub}` : h.title, group: h.kind === "bom" ? "BoMs" : "Orders", words: text, run: () => router.push(h.href) }));
  };

  const setup = <Setup links={nav.setup.map((p) => ({ ...p, href: carryPeriod(p.href, query) }))} name={user.name} />;

  return (
    <AppShell
      nav="side" top="corner" bottomBar title={here?.label ?? "ATC"} items={items}
      brand={<NextLink href="/" className="new-brand" aria-label="ATC, home">ATC</NextLink>}
      start={<div ref={openSlot} className="new-top" />}
      onSearch={() => setFinding(true)} searchWords="Find an MO or BoM"
      // a phone has no foot of the menu, so Setup stands in its bar
      foot={!phone && setup} notifications={phone && setup}
      banner={version && <Banner kind="update" action={<><Button onClick={version.reload}>Reload now</Button><Button variant="quiet" onClick={version.later}>Later</Button></>} />}
    >
      <TopSlot.Provider value={slot}>{children}</TopSlot.Provider>
      <CommandPalette open={finding} onOpen={setFinding} commands={pages} find={find} />
    </AppShell>
  );
}

function Setup({ links, name }: { links: NavPage[]; name: string }) {
  const router = useRouter(), { theme } = useHadi(), [leaving, leave] = useTransition(), install = useInstallWay(), toast = useToast(), [confirm, dialog] = useConfirm();
  const everywhere = async () => { if (await confirm({ title: "Sign out on every device?", body: "This one too. Work typed and not saved on any of them is lost.", confirm: "Sign out everywhere", danger: true })) leave(() => signOutEverywhere()); };
  const items: MenuEntry[] = [
    ...links.map((l): MenuEntry => {
      const Icon = NAV_ICON[l.icon];
      return { label: l.label, icon: <Icon size={ICON} aria-hidden />, onSelect: () => router.push(l.href) };
    }),
    "line",
    theme === "dark"
      ? { label: "Switch to light", icon: <Sun size={ICON} aria-hidden />, onSelect: () => keepTheme("light") }
      : { label: "Switch to dark", icon: <Moon size={ICON} aria-hidden />, onSelect: () => keepTheme("dark") },
    ...(install ? [{ label: "Install the app", icon: <Download size={ICON} aria-hidden />, onSelect: () => (install === "prompt" ? void installApp() : toast("In Safari press Share, then Add to Home Screen")) }] : []),
    { label: `Sign out ${name}`, icon: <LogOut size={ICON} aria-hidden />, disabled: leaving, onSelect: () => leave(() => signOut()) },
    { label: "Sign out on every device", icon: <MonitorX size={ICON} aria-hidden />, disabled: leaving, onSelect: () => void everywhere() },
  ];
  return <>{dialog}<Menu align="end" items={items} trigger={<IconButton label="Setup and account" tip={false} icon={<Sign name="machine" />} className="new-setup" />} /></>;
}
