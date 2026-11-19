"use client";

import { createContext, useContext, useMemo } from "react";
import { canSeePath } from "@/lib/domain/tabs";
import { useCarriedLine, useOwnLine } from "@/components/LineContext";

// The screens switched off for the signed-in account (lib/domain/tabs.ts),
// for the menus and view switches to leave out. The pages guard themselves
// on the server; this only keeps a hidden screen out of sight.

const HiddenTabs = createContext<ReadonlySet<string>>(new Set());

/** The account is an admin — the admin-only pages (the imports, Settings) open for it. */
const Admin = createContext(false);

export function TabAccessProvider({ hidden, admin = false, children }: { hidden: string[]; admin?: boolean; children: React.ReactNode }) {
  const key = hidden.join(",");
  const set = useMemo(() => new Set(key ? key.split(",") : []), [key]);
  return <HiddenTabs.Provider value={set}><Admin.Provider value={admin}>{children}</Admin.Provider></HiddenTabs.Provider>;
}

/** Whether the signed-in account is an admin — for a link to an admin-only
 *  page to leave itself out; the page guards itself on the server. */
export function useIsAdmin(): boolean {
  return useContext(Admin);
}

/** Whether this account sees the screen at `href`. An address that names no
 *  line opens on the line the page carries or the person's own, so that is
 *  the line whose screen is asked about where the two lines have one each
 *  (the Plan Tracker, Painting). */
export function useCanSee(): (href: string) => boolean {
  const hidden = useContext(HiddenTabs);
  const own = useOwnLine();
  const carried = useCarriedLine();
  return (href: string) => canSeePath(hidden, href, carried ?? own);
}
