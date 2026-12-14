"use client";

import { createContext, useCallback, useContext, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";

// The Dashboard's page body: a picked day, shift or month answers at once (the figures dim while the new ones come)
// instead of the page standing still until the server has them.
const Go = createContext<((href: string) => void) | null>(null);
/** Moves the Dashboard to a picked day / shift / month; outside a DashFrame, a plain move. */
export function useDashGo(): (href: string) => void {
  const go = useContext(Go), router = useRouter();
  return go ?? ((href) => router.push(href, { scroll: false }));
}

export function DashFrame({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const go = useCallback((href: string) => start(() => router.push(href, { scroll: false })), [router]);
  return (
    <Go.Provider value={go}>
      <div className={`space-y-5 dash transition-opacity ${pending ? "opacity-50" : ""}`} aria-busy={pending || undefined}>
        {children}
      </div>
    </Go.Provider>
  );
}

export function DashboardLinks() {
  const openSection = (e: React.MouseEvent<HTMLElement>) => {
    const link = e.target;
    if (!(link instanceof HTMLAnchorElement)) return;
    const section = document.getElementById(link.hash.slice(1));
    if (section instanceof HTMLDetailsElement) section.open = true;
  };
  return (
    <nav onClick={openSection} aria-label="Dashboard sections" className="flex gap-4 flex-wrap text-xs font-semibold text-brand-ink">
      <a href="#orders">Management report ↓</a>
      <a href="#production">Daily production ↓</a>
      <a href="#kpis">Week &amp; month ↓</a>
      <a href="#today">Today’s risks ↓</a>
      <a href="#analysis">Stage analysis ↓</a>
    </nav>
  );
}
