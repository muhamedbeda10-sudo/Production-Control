import type { useRouter } from "next/navigation";
import { bare, besideOf, onDayOf } from "@/lib/domain/panel";
import { looksChanged } from "./look/useLook";
import { panelsChanged, readAhead } from "./panel/usePanelRead";

/** How long the hand rests on a link before what it opens is read: a hand passing over a list reads nothing. */
const RESTS_MS = 80;
/** The same address is not read again for this long: the router keeps it for the same time (`staleTimes.static`, next.config.ts). */
const KEPT_MS = 30_000;

/** Listens for the hand resting on a link, and gives back what stops it (`useAhead`). */
export function readsAhead(router: ReturnType<typeof useRouter>): () => void {
  const asked = new Map<string, number>();
  let rest: ReturnType<typeof setTimeout> | undefined, on: HTMLAnchorElement | null = null;
  const read = (a: HTMLAnchorElement) => {
    if (!a.isConnected || a.origin !== location.origin || a.hasAttribute("download") || (a.target && a.target !== "_self") || /^\/(api|uploads)\//.test(a.pathname)) return;
    const to = a.pathname + a.search, here = location.pathname + location.search;
    if (to === here) return;
    if (!a.closest("nav,[data-full]") && besideOf(bare(here), to)) { readAhead(onDayOf(bare(to), location.search)); return; }
    if (Date.now() - (asked.get(to) ?? 0) < KEPT_MS) return;
    asked.set(to, Date.now());
    router.prefetch(to, { kind: "full" });
  };
  const over = (e: PointerEvent) => {
    const a = e.pointerType === "mouse" && e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
    if (a === on) return;
    on = a;
    clearTimeout(rest);
    if (a) rest = setTimeout(() => read(a), RESTS_MS);
  };
  document.addEventListener("pointerover", over, { passive: true });
  return () => { clearTimeout(rest); document.removeEventListener("pointerover", over); };
}

/** The page was read again, as after every write: what was kept of the panels and the cards is old, whoever wrote. */
export function readAgain(): void { panelsChanged(); looksChanged(); }
