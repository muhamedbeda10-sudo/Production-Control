"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { OPEN_SEARCH_EVENT, type SearchPage } from "@/lib/domain/globalSearch";

// The shortcut is available immediately. Load the search dialog when the user first asks for it.
const SearchBox = dynamic(() => import("./GlobalSearch").then((m) => m.SearchBox));

export function useGlobalSearch(pages: SearchPage[], userId: number): { show: () => void; modal: React.ReactNode } {
  const [open, setOpen] = useState(false);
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
  return { show: () => setOpen(true), modal: open ? <SearchBox pages={pages} userId={userId} onClose={() => setOpen(false)} /> : null };
}
