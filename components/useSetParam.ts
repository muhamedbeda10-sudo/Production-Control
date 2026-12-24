"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** The closed orders of the list: the server sends them only while the
 *  address asks (?closed=1), so the address follows the Status filter both
 *  ways — back on Open, they stop riding along on every save's re-render.
 *  True while the rows asked for are still on their way. */
export function useClosedRows(status: string, sent: boolean): boolean {
  const wanted = status === "closed" || status === "all";
  const router = useRouter();
  useEffect(() => {
    if (wanted === sent) return;
    // the address as it stands now: the filter just picked is in it already (useAddress), and not yet in the router's
    const p = new URLSearchParams(window.location.search);
    if (wanted) p.set("closed", "1"); else p.delete("closed");
    const q = p.toString();
    router.replace(`${window.location.pathname}${q ? `?${q}` : ""}`, { scroll: false });
  }, [wanted, sent, router]);
  return wanted && !sent;
}
