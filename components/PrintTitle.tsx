"use client";

import { useEffect } from "react";

// the page's own title while a printout borrows it, null otherwise — one for
// the page, as a printout with a header per machine sets it once per header
let pageTitle: string | null = null;

/** A printout takes its report's name: Save as PDF names the file after the
 *  page's title, so the header's title stands in for it while printing. */
export function PrintTitle({ title }: { title: string }) {
  useEffect(() => {
    const before = () => {
      pageTitle ??= document.title;
      document.title = title;
    };
    const after = () => {
      if (pageTitle === null) return;
      document.title = pageTitle;
      pageTitle = null;
    };
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
      after();
    };
  }, [title]);
  return null;
}
