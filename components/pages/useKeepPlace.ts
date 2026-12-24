"use client";

import { useEffect } from "react";

// Back opens a list where it was left: how far each list was scrolled, by the address it stood under. The browser does
// it for a page; a table that scrolls inside its own frame it knows nothing of.
const places = new Map<string, number[]>();
const here = () => window.location.pathname + window.location.search;
const lists = () => [...document.querySelectorAll<HTMLElement>(".hd-scroll")];

export function useKeepPlace(): void {
  useEffect(() => {
    let timer = 0;
    const keep = () => { const tops = lists().map((x) => x.scrollTop); if (tops.some(Boolean)) places.set(here(), tops); else places.delete(here()); };
    const back = () => {
      const tops = places.get(here()), old = new Set(lists()), until = Date.now() + 5000;
      window.clearInterval(timer);
      if (!tops) return;
      timer = window.setInterval(() => {
        const now = lists();
        if (Date.now() > until) { window.clearInterval(timer); return; }
        if (now.length < tops.length || now.some((x) => old.has(x)) || now.some((x, i) => x.scrollHeight - x.clientHeight < (tops[i] ?? 0) - 1)) return;
        window.clearInterval(timer);
        now.forEach((x, i) => { x.scrollTop = tops[i] ?? 0; });
      }, 60);
    };
    document.addEventListener("click", keep, true);
    window.addEventListener("popstate", back);
    return () => { window.clearInterval(timer); document.removeEventListener("click", keep, true); window.removeEventListener("popstate", back); };
  }, []);
}
