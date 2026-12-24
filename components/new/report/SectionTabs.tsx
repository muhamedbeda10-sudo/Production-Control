"use client";

import { useState, type ReactNode } from "react";
import { Tabs } from "hadi-next";

/** A section's tabs (#828): the blocks that name a tab, one tab shown at a time; the printed page and the Excel file hold
 *  every tab. */
export function SectionTabs({ label, tabs, panels }: { label: string; tabs: string[]; panels: ReactNode[] }) {
  const [on, setOn] = useState(tabs[0]);
  return <div className="new-section-tabs"><Tabs label={label} value={on} onChange={setOn} tabs={tabs.map((t) => ({ value: t, label: t }))} />{tabs.map((t, i) => <div key={t} data-off={t === on ? undefined : ""}>{panels[i]}</div>)}</div>;
}
