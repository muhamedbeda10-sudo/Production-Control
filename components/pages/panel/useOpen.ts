"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { openLook } from "./lookStore";

/** Goes to an address from a press that is no link (a bar, a mark of a chart, the ring): beside the page where it is a
 *  thing with a panel, else to its page (ADR 0145). */
export function useOpen(): (to: string) => void {
  const router = useRouter();
  return useCallback((to: string) => { if (!openLook(to)) router.push(to, { scroll: !to.startsWith(window.location.pathname) }); }, [router]);
}
