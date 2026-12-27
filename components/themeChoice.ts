"use client";

import { useEffect, useSyncExternalStore } from "react";
import { THEME_KEY, themeChoice, type ThemeChoice } from "@/lib/domain/theme";

const CHANGED = "app:theme";
const YEAR_S = 31_536_000;
/** The choice the server read in the cookie was given up since. */
let given = false;

function stored(): ThemeChoice | null {
  try { return themeChoice(localStorage.getItem(THEME_KEY)); } catch { return null; }
}
const keepCookie = (t: ThemeChoice) => { document.cookie = `${THEME_KEY}=${t}; path=/; max-age=${YEAR_S}; samesite=lax`; };

/** Keep the choice for every page of the app on this browser. */
export function keepTheme(t: ThemeChoice): void {
  try { localStorage.setItem(THEME_KEY, t); } catch { /* private mode: the cookie still holds it */ }
  keepCookie(t);
  given = false;
  window.dispatchEvent(new Event(CHANGED));
}

/** Give the choice up on this browser: the look follows the device again. */
export function followDevice(): void {
  given = true;
  try { localStorage.removeItem(THEME_KEY); } catch { /* private mode: only the cookie held it */ }
  document.cookie = `${THEME_KEY}=; path=/; max-age=0; samesite=lax`;
  window.dispatchEvent(new Event(CHANGED));
}

const subscribe = (f: () => void) => {
  window.addEventListener("storage", f);
  window.addEventListener(CHANGED, f);
  return () => { window.removeEventListener("storage", f); window.removeEventListener(CHANGED, f); };
};

/** The theme a page is drawn in: the choice kept, else the device's. `sent` is what the server read in the cookie. */
export function useThemeChoice(sent: ThemeChoice | null): ThemeChoice | "system" {
  const t = useSyncExternalStore(subscribe, () => stored() ?? (given ? null : sent), () => sent);
  // a choice made before the cookie was there reaches the server from the next page on
  useEffect(() => { if (t && t !== sent) keepCookie(t); }, [t, sent]);
  return t ?? "system";
}
