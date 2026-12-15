"use client";

import { useState, type ReactNode } from "react";
import { Segmented } from "@/components/primitives";

/** A section's tabs (#828): the blocks that name a tab, one tab shown at a time (the app's own switch); the printed page
 *  and the Excel file hold every tab. */
export function SectionTabs({ label, tabs, panels }: { label: string; tabs: string[]; panels: ReactNode[] }) {
  const [on, setOn] = useState(tabs[0]);
  return (
    <div className="min-w-0 col-span-full space-y-3">
      <Segmented tabs label={label} value={on} onChange={setOn} className="report-tabs no-print" options={tabs.map((t) => ({ value: t, label: t }))} />
      {tabs.map((t, i) => <div key={t} className={t === on ? "" : "hidden print:block"}>{panels[i]}</div>)}
    </div>
  );
}
