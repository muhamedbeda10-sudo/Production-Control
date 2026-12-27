"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

/** What a link opens is read while the hand rests on it, so that the press finds it there (#1414): a page, or the thing
 *  that opens beside the page. A mouse alone does so, and a link to a file or another site is left. It comes after the
 *  page itself, whose first load it is no part of; without it a press reads what it opens, as ever.
 *  `read` is new each time the server gives the frame again, as it does after every write and on no move between pages:
 *  what was read before it is then old. */
export function useAhead(read: unknown): void {
  const router = useRouter(), was = useRef(read);
  useEffect(() => {
    if (was.current === read) return;
    was.current = read;
    import("./ahead").then((m) => m.readAgain(), () => undefined);
  }, [read]);
  useEffect(() => {
    let stop: (() => void) | undefined, gone = false;
    import("./ahead").then((m) => { if (!gone) stop = m.readsAhead(router); }, () => undefined);
    return () => { gone = true; stop?.(); };
  }, [router]);
}
