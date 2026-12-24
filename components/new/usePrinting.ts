"use client";

import { useEffect, useState } from "react";
import { flushSync } from "react-dom";

/** Printing a list: a long one draws only the rows in view, so while `printing` is true the page draws every row, prints,
 *  and goes back. The browser's own print does the same. */
export function usePrinting(): { printing: boolean; print: () => void } {
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const all = () => flushSync(() => setPrinting(true)), back = () => setPrinting(false);
    window.addEventListener("beforeprint", all);
    window.addEventListener("afterprint", back);
    return () => { window.removeEventListener("beforeprint", all); window.removeEventListener("afterprint", back); };
  }, []);
  return { printing, print: () => { setPrinting(true); requestAnimationFrame(() => window.print()); } };
}
