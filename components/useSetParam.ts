"use client";

import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect } from "react";

/** The current address with some query parameters changed (null removes
 *  one), and a #hash — for a link or a push that keeps the rest of the page. */
export function useHrefWith() {
  const pathname = usePathname();
  const params = useSearchParams();
  return useCallback(
    (set: Record<string, string | null>, hash = "") => {
      const p = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(set)) if (v === null) p.delete(k); else p.set(k, v);
      const q = p.toString();
      return `${pathname}${q ? `?${q}` : ""}${hash ? `#${hash}` : ""}`;
    },
    [pathname, params]
  );
}

/** The Plan Tracker's closed orders: the server sends them only while the
 *  address asks (?closed=1), so the address follows the Status filter both
 *  ways — back on Open, they stop riding along on every save's re-render.
 *  True while the rows asked for are still on their way. */
export function useClosedRows(status: string, sent: boolean): boolean {
  const wanted = status === "closed" || status === "all";
  const router = useRouter();
  const hrefWith = useHrefWith();
  useEffect(() => {
    if (wanted !== sent) router.replace(hrefWith({ closed: wanted ? "1" : null }), { scroll: false });
  }, [wanted, sent, router, hrefWith]);
  return wanted && !sent;
}
