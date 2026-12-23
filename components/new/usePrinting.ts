"use client";

import { useEffect, useState } from "react";

/** Printing a list: a long one draws only the rows in view, so while `printing` is true the page draws every row, prints,
 *  and goes back. */
export function usePrinting(): { printing: boolean; print: () => void } {
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    if (!printing) return;
    const back = () => setPrinting(false), at = requestAnimationFrame(() => window.print());
    window.addEventListener("afterprint", back);
    return () => { cancelAnimationFrame(at); window.removeEventListener("afterprint", back); };
  }, [printing]);
  return { printing, print: () => setPrinting(true) };
}
