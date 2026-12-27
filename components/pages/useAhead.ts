"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** What a link opens is read while the hand rests on it, so that the press finds it there (#1414): a page, or the thing
 *  that opens beside the page. A mouse alone does so, and a link to a file or another site is left. It comes after the
 *  page itself, whose first load it is no part of; without it a press reads what it opens, as ever. */
export function useAhead(): void {
  const router = useRouter();
  useEffect(() => {
    let stop: (() => void) | undefined, gone = false;
    import("./ahead").then((m) => { if (!gone) stop = m.readsAhead(router); }, () => undefined);
    return () => { gone = true; stop?.(); };
  }, [router]);
}
