"use client";

import { useState } from "react";
import Link from "next/link";
import { History, ScrollText } from "lucide-react";
import { HistoryModal } from "@/components/HistoryModal";

/** Where a kind of recording is gone back to where it is worked (H4, Beda 10-12 04:18): a day's attendance recordings on
 *  Shifts, the plan orders' uploads and edits on Orders. Opens their Change history; `logHref` also opens the Log. */
export function RecordedHistoryButton({ query, title, label, logHref }: { query: string; title: string; label: string; logHref?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen(true)}><History size={14} aria-hidden /> {label}</button>
      {logHref && <Link href={logHref} className="btn btn-ghost btn-sm"><ScrollText size={14} aria-hidden /> Open in the Log</Link>}
      {open && <HistoryModal title={title} query={query} onClose={() => setOpen(false)} />}
    </span>
  );
}
