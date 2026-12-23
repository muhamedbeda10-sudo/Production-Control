"use client";

import { useEffect, useSyncExternalStore } from "react";
import { THEME_KEY, themeChoice, type ThemeChoice } from "@/lib/domain/theme";

const CHANGED = "app:theme";
const YEAR_S = 31_536_000;

function stored(): ThemeChoice | null {
  try { return themeChoice(localStorage.getItem(THEME_KEY)); } catch { return null; }
}
const keepCookie = (t: ThemeChoice) => { document.cookie = `${THEME_KEY}=${t}; path=/; max-age=${YEAR_S}; samesite=lax`; };

/** Keep the choice for every page of the app on this browser. */
export function keepTheme(t: ThemeChoice): void {
  try { localStorage.setItem(THEME_KEY, t); } catch { /* private mode: the cookie still holds it */ }
  keepCookie(t);
  window.dispatchEvent(new Event(CHANGED));
}

const subscribe = (f: () => void) => {
  window.addEventListener("storage", f);
  window.addEventListener(CHANGED, f);
  return () => { window.removeEventListener("storage", f); window.removeEventListener(CHANGED, f); };
};

/** The theme a page of /new is drawn in: the choice kept, else the device's. `sent` is what the server read in the cookie. */
export function useThemeChoice(sent: ThemeChoice | null): ThemeChoice | "system" {
  const t = useSyncExternalStore(subscribe, () => stored() ?? sent, () => sent);
  // a choice made before the cookie was there reaches the server from the next page on
  useEffect(() => { if (t && t !== sent) keepCookie(t); }, [t, sent]);
  return t ?? "system";
}
