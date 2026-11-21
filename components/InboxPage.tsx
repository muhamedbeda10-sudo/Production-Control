"use client";

import { useState } from "react";
import { InboxWorkspace } from "@/components/InboxWorkspace";
import type { InboxTab } from "@/lib/domain/inbox";

/** The /inbox page: the inbox window laid into the page, at full size. */
export function InboxPage({ tab: firstTab, openItem }: { tab: InboxTab; openItem: number | null }) {
  const [tab, setTab] = useState<InboxTab>(firstTab);
  return (
    <div className="h-[var(--page-fill)] min-h-[420px] bg-surface border rounded-xl overflow-hidden shadow-[var(--shadow-sm)]">
      <InboxWorkspace layout="page" tab={tab} onTab={setTab} openItem={openItem} />
    </div>
  );
}
