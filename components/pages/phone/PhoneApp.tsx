"use client";

import { useEffect, useState, useSyncExternalStore, useTransition } from "react";
import dynamic from "next/dynamic";
import { ALargeSmall, Bell, Download, LogOut, ListChecks, Menu as MenuIcon, Moon, Smartphone, Sun } from "lucide-react";
import { Banner, Button, HadiProvider, Dialog, IconButton, Menu, ToastProvider, useHadi, useToast, type MenuEntry } from "hadi-ui";
import { CardListsProvider } from "@/components/pages/look/pieces";
import { installApp, useInstallWay } from "@/components/installApp";
import { useNewVersion } from "@/components/newVersion";
import { AtcLogo, AtcOpens } from "@/components/pages/AtcLogo";
import { keptStore } from "@/components/pages/keptStore";
import { followDevice, keepTheme, useThemeChoice } from "@/components/themeChoice";
import type { CardsHeld } from "@/lib/domain/cardPieces";
import type { ThemeChoice } from "@/lib/domain/theme";
import { sizesOf, type ChosenSizes } from "@/lib/domain/userPrefs";
import { signOut } from "@/lib/signOut";
import { forgetPhone } from "./draft";
import { againOnThisPhone, offThisPhone } from "./phoneNotices";
import PhoneAssistant from "./PhoneAssistant";

// The whole application of a phone (#1375, Beda 27-12): the assistant over the full screen, and beside it only the
// person's own choices. Nothing here leads to a page of the app. Its look is app/(phone)/phone.css alone.

const SizeChoice = dynamic(() => import("@/components/pages/SizeChoice"), { ssr: false });
const KeptList = dynamic(() => import("@/components/pages/assistant/KeptList"), { ssr: false });
const Notices = dynamic(() => import("./Notices"), { ssr: false });
const ICON = 18;

export function PhoneApp({ name, theme, opens, kept, cards }: { name: string; theme: ThemeChoice | null; opens: boolean; kept: { key: string; value: string }[]; /** What the cards hold, where it was changed. */ cards: CardsHeld }) {
  const [store] = useState(() => keptStore(kept)), [sizes, setSizes] = useState(() => sizesOf(store.read("sizes"))), look = useThemeChoice(theme);
  return (
    <HadiProvider fullPage store={store} density="comfortable" textSize={sizes.text} locale="en-GB" theme={look}>
      <ToastProvider><CardListsProvider value={cards}><Screen name={name} chosen={look !== "system"} sizes={sizes} onSizes={(s) => { setSizes(s); store.write("sizes", s); }} /></CardListsProvider></ToastProvider>
      {opens && <AtcOpens />}
    </HadiProvider>
  );
}

const subscribe = (f: () => void) => { window.addEventListener("online", f); window.addEventListener("offline", f); return () => { window.removeEventListener("online", f); window.removeEventListener("offline", f); }; };

function Screen({ name, chosen, sizes, onSizes }: { name: string; /** the look was chosen here, not the phone's */ chosen: boolean; sizes: ChosenSizes; onSizes: (s: ChosenSizes) => void }) {
  const { theme } = useHadi(), online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true), version = useNewVersion(), [sizing, setSizing] = useState(false), [keeps, setKeeps] = useState(false), [telling, setTelling] = useState(false);
  useEffect(() => {
    // the phone's own bar goes on from the head of the page
    const head = document.querySelector(".hd-assistant-head");
    if (head) for (const m of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) { m.media = ""; m.content = getComputedStyle(head).backgroundColor; }
  }, [theme]);
  // a phone with no connection opens on a screen of the app that keeps what is typed, never on the browser's own
  useEffect(() => { void navigator.serviceWorker?.register("/sw.js").catch(() => undefined); void againOnThisPhone(); }, []);
  return (
    <main className="new-phone">
      {online ? version && <Banner kind="update" action={<Button onClick={version.reload}>Reload now</Button>} /> : <Banner kind="offline"><span dir="rtl">مفيش نت. اكتب براحتك، الكلام محفوظ لحد ما يرجع.</span></Banner>}
      <div className="new-phone-in">
        <PhoneAssistant online={online} />
        <span className="new-phone-logo"><AtcLogo size={17} name="ATC" /></span>
        <span className="new-phone-menu"><OwnMenu name={name} chosen={chosen} onSize={() => setSizing(true)} onKept={() => setKeeps(true)} onNotices={() => setTelling(true)} /></span>
      </div>
      {sizing && <SizeChoice value={sizes} onChange={onSizes} onClose={() => setSizing(false)} />}
      {keeps && <Dialog open onClose={() => setKeeps(false)} title="What it keeps of you"><KeptList /></Dialog>}
      {telling && <Dialog open onClose={() => setTelling(false)} title="Notices on this phone"><Notices /></Dialog>}
    </main>
  );
}

function OwnMenu({ name, chosen, onSize, onKept, onNotices }: { name: string; chosen: boolean; onSize: () => void; onKept: () => void; onNotices: () => void }) {
  const { theme } = useHadi(), install = useInstallWay(), toast = useToast(), [leaving, leave] = useTransition();
  const items: MenuEntry[] = [
    ...(install ? [{ label: "Install the app", icon: <Download size={ICON} aria-hidden />, onSelect: () => (install === "prompt" ? void installApp() : toast("In Safari press Share, then Add to Home Screen")) }] : []),
    theme === "dark" ? { label: "Switch to light", icon: <Sun size={ICON} aria-hidden />, onSelect: () => keepTheme("light") } : { label: "Switch to dark", icon: <Moon size={ICON} aria-hidden />, onSelect: () => keepTheme("dark") },
    ...(chosen ? [{ label: "Light or dark as the phone", icon: <Smartphone size={ICON} aria-hidden />, onSelect: followDevice }] : []),
    { label: "Notices on this phone", icon: <Bell size={ICON} aria-hidden />, onSelect: onNotices },
    { label: "What it keeps of you", icon: <ListChecks size={ICON} aria-hidden />, onSelect: onKept },
    { label: "Size of words", icon: <ALargeSmall size={ICON} aria-hidden />, onSelect: onSize },
    { label: `Sign out ${name}`, icon: <LogOut size={ICON} aria-hidden />, disabled: leaving, onSelect: () => { forgetPhone(); leave(async () => { await offThisPhone(); await signOut(); }); } },
  ];
  return <Menu align="end" items={items} trigger={<IconButton label="Menu" tip={false} icon={<MenuIcon aria-hidden />} />} />;
}
