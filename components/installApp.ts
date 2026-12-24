"use client";

import { useSyncExternalStore } from "react";

// "Install the app": puts it on the home screen of a phone or tablet, or on the desktop, as its own application. Chrome,
// Edge and Android offer the install themselves; an iPhone or iPad only installs from Safari's Share menu, so there the
// way is said. Nothing is offered once the app runs installed, or where the browser cannot install it.

interface InstallPrompt extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> }
type Way = "prompt" | "share" | null;

// the browser offers the install once, early in the page's life: kept here for a menu opened later
let offered: InstallPrompt | null = null;
const listeners = new Set<() => void>();
const keep = (p: InstallPrompt | null) => { offered = p; listeners.forEach((f) => f()); };
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); keep(e as InstallPrompt); });
  window.addEventListener("appinstalled", () => keep(null));
}

const installed = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const isApple = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const wayNow = (): Way => (installed() ? null : offered ? "prompt" : isApple() ? "share" : null);
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

/** How the app is installed here: the browser's own question, Safari's Share menu, or not at all. */
export const useInstallWay = (): Way => useSyncExternalStore(subscribe, wayNow, () => null);

/** Ask the browser to install it. */
export async function installApp(): Promise<void> {
  const p = offered;
  if (!p) return;
  await p.prompt();
  await p.userChoice.catch(() => undefined);
  keep(null); // an offer is good for one use
}
