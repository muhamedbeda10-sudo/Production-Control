"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { findOnTracker } from "@/components/FilterControls";
import { TableSkeleton } from "@/components/TableSkeleton";
import { trackerHref } from "@/lib/domain/links";
import type { ProductLine } from "@/lib/domain/lines";

// The browser's half of an order's link (app/tracker/find): the search is set
// here, in the tracker's address and in this tab's storage — every other
// filter off, the closed orders too when they are what the link is about —
// and the tracker takes this page's place, so Back returns to the screen the
// link was on.
export function TrackerFind({ line, text, closed }: { line: ProductLine; text: string; closed: boolean }) {
  const router = useRouter();
  useEffect(() => {
    const href = trackerHref(0, "monthly", line) + findOnTracker(line, text, closed);
    // the closed orders are sent only when asked for (?closed=1)
    router.replace(closed ? `${href}&closed=1` : href);
  }, [line, text, closed, router]);
  return (
    <div role="status">
      <span className="sr-only">Opening the Plan Tracker on <span className="ltr">{text}</span>…</span>
      <TableSkeleton rows={6} />
    </div>
  );
}
