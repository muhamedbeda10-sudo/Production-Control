"use client";

import { createContext, useCallback, useContext, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";

// A report's page body (ADR 0107): a picked day, shift, period or month answers at once (the figures dim while the new
// ones come) instead of the page standing still until the server has them.
const Go = createContext<((href: string) => void) | null>(null);
/** Moves the report to a picked filter; outside a ReportFrame, a plain move. */
export function useReportGo(): (href: string) => void {
  const go = useContext(Go), router = useRouter();
  return go ?? ((href) => router.push(href, { scroll: false }));
}

export function ReportFrame({ children }: { children: ReactNode }) {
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
