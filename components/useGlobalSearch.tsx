"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { OPEN_SEARCH_EVENT, type SearchPage } from "@/lib/domain/globalSearch";

// The shortcut is available immediately. The dialog's code is fetched once the page is idle, or when it is asked for.
const load = () => import("./GlobalSearch");
const SearchBox = dynamic(() => load().then((m) => m.SearchBox));

export function useGlobalSearch(pages: SearchPage[], userId: number): { show: () => void; modal: React.ReactNode } {
  const [open, setOpen] = useState(false);
  // what is typed between the click and the box showing (its code still on the way) opens in the box: no letter is lost
  const early = useRef("");
  const [first, setFirst] = useState<string | null>(null);
  useEffect(() => {
    const t = window.setTimeout(() => void load().catch(() => {}), 1500);
    return () => window.clearTimeout(t);
  }, []);
  useEffect(() => {
    if (!open || first !== null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key.length === 1) early.current += e.key;
      else if (e.key === "Backspace") early.current = early.current.slice(0, -1);
      else if (e.key === "Escape") { early.current = ""; setOpen(false); }
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    // no code (offline, an old tab after a deploy): the keys go back to the page
    load().then(() => setFirst(early.current), () => { early.current = ""; setOpen(false); });
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, first]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // the key's place on the keyboard, so it answers under an Arabic layout too
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === "KeyK") {
        e.preventDefault();
        setOpen(true);
      }
    };
    // the AI ring's Search tile asks for it by an event
    const onAsk = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_SEARCH_EVENT, onAsk);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_SEARCH_EVENT, onAsk);
    };
  }, []);
  return { show: () => setOpen(true), modal: open && first !== null ? <SearchBox pages={pages} userId={userId} start={first} onClose={() => { setOpen(false); setFirst(null); early.current = ""; }} /> : null };
}
