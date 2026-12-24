import { ViewTabs } from "@/components/pages/ViewTabs";

/** One table of a part of Setup, with the address it opens at. */
export interface SetupTab { value: string; label: string; href: string }

export function SetupViews({ label, tabs, here }: { label: string; tabs: readonly SetupTab[]; here: string }) {
  if (tabs.length < 2) return null;
  return <ViewTabs label={label} value={here} tabs={tabs.map((t) => ({ value: t.value, label: t.label, href: t.href }))} />;
}
