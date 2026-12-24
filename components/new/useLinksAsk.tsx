"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useConfirm } from "hadi-next";
import { useUnsaved } from "@/components/useUnsaved";

/** Something typed in the page and not saved: a link to another view or page asks before it goes, as closing the window
 *  does (useUnsaved). `what` names it; put the answer in the page. */
export function useLinksAsk(what: string | false): ReactNode {
  const router = useRouter(), [confirm, dialog] = useConfirm();
  useUnsaved(what);
  useEffect(() => {
    if (!what) return;
    const onClick = (e: MouseEvent) => {
      const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!a || e.button || e.ctrlKey || e.metaKey || e.shiftKey || a.target === "_blank" || a.hasAttribute("download") || a.origin !== window.location.origin) return;
      e.preventDefault(); e.stopPropagation();
      void confirm({ title: "Leave without saving?", body: `${what} will be lost: it is not saved.`, confirm: "Leave it", danger: true }).then((ok) => { if (ok) router.push(a.pathname + a.search + a.hash); });
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [what, confirm, router]);
  return dialog;
}
