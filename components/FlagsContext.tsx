"use client";

import { createContext, useContext } from "react";
import type { FlagKey } from "@/lib/domain/flags";

// The feature flags as they stand for the signed-in account (ADR 0029), handed down by the layout: a client part
// shows or hides itself by them. The server decides on its own again (lib/server/flags.ts flag()); this only keeps
// a part that is off out of sight.

const Flags = createContext<Partial<Record<FlagKey, boolean>>>({});

export function FlagsProvider({ flags, children }: { flags: Record<FlagKey, boolean>; children: React.ReactNode }) {
  return <Flags.Provider value={flags}>{children}</Flags.Provider>;
}

/** Whether `key` is on for this account; off outside the provider. */
export function useFlag(key: FlagKey): boolean {
  return useContext(Flags)[key] ?? false;
}
