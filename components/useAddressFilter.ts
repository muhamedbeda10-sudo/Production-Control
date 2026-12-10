"use client";

import { useCallback, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { PrefetchKind } from "next/dist/client/components/router-reducer/router-reducer-types";

/** A filter kept in the address that the server answers (the Dashboard's day / shift / month, the Shifts section, the
 *  week): `ready` fetches the pages its choices lead to while the choices are open (the whole page, data included,
 *  kept by the router), so the pick shows at once instead of after a trip to the server; `go` moves there in a
 *  transition, `pending` while it does. */
export function useAddressFilter() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const go = useCallback((href: string) => start(() => router.push(href, { scroll: false })), [router]);
  const ready = useCallback((hrefs: readonly string[]) => {
    for (const h of hrefs) router.prefetch(h, { kind: "full" as PrefetchKind });
  }, [router]);
  return { go, ready, pending };
}
