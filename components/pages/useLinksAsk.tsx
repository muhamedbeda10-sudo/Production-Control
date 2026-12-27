"use client";

import { useCallback, useContext, useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useConfirm } from "hadi-ui";
import { InPanel, openLook, usePanelTyped } from "@/components/pages/panel/lookStore";
import { useUnsaved } from "@/components/useUnsaved";

/** What leaving the page on screen would lose now, by its name. */
const typed: string[] = [];

/** Goes to an address of the application, or does what closes the form, and asks first where something typed on the page
 *  would be lost: for what leads away without a link, such as the ring or a panel's cross. Put the answer in the page. */
export function useLeave(): [(to: string | (() => void)) => void, ReactNode] {
  const router = useRouter(), [confirm, dialog] = useConfirm();
  const leave = useCallback((to: string | (() => void)) => {
    // what opens beside the page takes nothing of it away: only what is typed in the panel itself is asked about there
    if (typeof to === "string" && openLook(to)) return;
    const what = typed.at(-1), go = () => (typeof to === "string" ? router.push(to) : to());
    if (!what) go();
    else void confirm({ title: "Leave without saving?", body: `${what} will be lost: it is not saved.`, confirm: "Leave it", danger: true }).then((ok) => { if (ok) go(); });
  }, [confirm, router]);
  return [leave, dialog];
}

/** Something typed in the page and not saved: a link to another view or page asks before it goes, as closing the window
 *  does (useUnsaved). `what` names it; put the answer in the page. */
export function useLinksAsk(what: string | false): ReactNode {
  const [leave, dialog] = useLeave();
  useUnsaved(what);
  usePanelTyped(useContext(InPanel) && what);
  useEffect(() => {
    if (!what) return;
    typed.push(what);
    const onClick = (e: MouseEvent) => {
      const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!a || e.button || e.ctrlKey || e.metaKey || e.shiftKey || a.target === "_blank" || a.hasAttribute("download") || a.origin !== window.location.origin) return;
      e.preventDefault(); e.stopPropagation();
      leave(a.pathname + a.search + a.hash);
    };
    document.addEventListener("click", onClick, true);
    return () => { typed.splice(typed.indexOf(what), 1); document.removeEventListener("click", onClick, true); };
  }, [what, leave]);
  return dialog;
}
