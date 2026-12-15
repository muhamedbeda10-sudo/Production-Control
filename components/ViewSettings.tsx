"use client";

import { createContext, useContext, type ReactNode } from "react";
import { NO_VIEW_SETTINGS, progressTone, type ViewSettings, type ViewTableId } from "@/lib/domain/viewSettings";

// The screens' looks kept as data (ADR 0115, #875): read by the app shell once a page and handed down here, so a table
// opens with its kept sort, filters and saved views and a share is coloured by the kept limits, with no release.

const Ctx = createContext<ViewSettings>(NO_VIEW_SETTINGS);

export function ViewSettingsProvider({ value, children }: { value: ViewSettings; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** A table's kept view (its opening sort / filters and saved views), or none. */
export const useTableView = (id: ViewTableId | undefined) => {
  const s = useContext(Ctx);
  return id ? s.tables[id] ?? null : null;
};

/** The tone of a share by the kept colour limits. */
export function useProgressTone(): (v: number | null) => ReturnType<typeof progressTone> {
  const { colours } = useContext(Ctx);
  return (v) => progressTone(v, colours);
}
