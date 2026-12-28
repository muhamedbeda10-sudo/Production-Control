"use client";

import { useEffect, useState } from "react";
import { readApart } from "./conversation";

/** Something of the chat the page reads by itself, anew when `moves` moves; what stands stays until the newer is there. */
export function useRead<T>(q: string, moves = ""): { data?: T; error?: string; again: () => void } {
  const [got, setGot] = useState<{ q: string; data?: T; error?: string }>({ q }), [tries, setTries] = useState(0);
  useEffect(() => {
    let on = true;
    void readApart<T>(q).then((r) => { if (on) setGot((was) => (r.ok ? { q, data: r.data } : { q, data: was.q === q ? was.data : undefined, error: r.error })); });
    return () => { on = false; };
  }, [q, moves, tries]);
  const now = got.q === q ? got : { q };
  return { data: now.data, error: now.error, again: () => { setGot({ q }); setTries((n) => n + 1); } };
}
