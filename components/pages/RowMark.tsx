"use client";
import { useLayoutEffect, useRef } from "react";

/** Says on a table's own row what one of its cells knows: a voided row, the row in hand, one that moved. Hadi's row takes
    no mark from the page, and the style that looked for it from the row (`tr:has(...)`) was worked out again for every
    piece of a table as it was drawn: up to 0.6 s on a long report (docs/performance.md, 7). */
export type RowIs = "voided" | "current" | "photo" | "moved";
export function RowMark({ is }: { is: RowIs }) {
  const at = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const row = at.current?.closest("tr"), mark = `data-row-${is}`;
    row?.setAttribute(mark, "");
    return () => row?.removeAttribute(mark);
  }, [is]);
  return <i ref={at} hidden />;
}
