"use client";

import { useSyncExternalStore } from "react";

// What the app's 3D views share (components/Floor3D.tsx),
// kept clear of three.js so a page asks whether it can draw before fetching it.

let webgl: boolean | null = null;
/** Whether this browser draws WebGL — asked once. */
function webglOk(): boolean {
  if (webgl === null) {
    try {
      const c = document.createElement("canvas");
      webgl = !!(c.getContext("webgl2") || c.getContext("webgl"));
    } catch {
      webgl = false;
    }
  }
  return webgl;
}
const noSubscribe = () => () => {};

/** Whether this browser draws WebGL (the server assumes it does), so one
 *  without it never fetches three.js; a renderer that fails all the same says
 *  so through its onFail. */
export function useWebgl(): boolean {
  return useSyncExternalStore(noSubscribe, webglOk, () => true);
}

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
function onMotionPref(change: () => void) {
  const mq = window.matchMedia(REDUCED_MOTION);
  mq.addEventListener("change", change);
  return () => mq.removeEventListener("change", change);
}
/** Whether the device asks for less motion, now. */
export const lessMotionNow = () => window.matchMedia(REDUCED_MOTION).matches;

/** Whether the device asks for less motion — followed as it changes. */
export function useLessMotion(): boolean {
  return useSyncExternalStore(onMotionPref, lessMotionNow, () => false);
}

/** A CSS colour as the theme has it: a token (`--x` or `var(--x)`) read — one
 *  missing falls back to the "other product" grey — and any other colour as it is. */
export function readVar(css: CSSStyleDeclaration, value: string): string {
  const token = /^(?:var\()?(--[^)\s]+)\)?$/.exec(value.trim())?.[1];
  if (!token) return value;
  return css.getPropertyValue(token).trim() || css.getPropertyValue("--prod-other").trim();
}

/** Calls `repaint` when the theme switches — not on every class the page puts
 *  on <html> (the assistant's window adds its own). Returns its undo. */
export function watchTheme(repaint: () => void): () => void {
  let dark = document.documentElement.classList.contains("dark");
  const mo = new MutationObserver(() => {
    const now = document.documentElement.classList.contains("dark");
    if (now === dark) return;
    dark = now;
    repaint();
  });
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => mo.disconnect();
}

/** A square canvas painted with a round gradient from its middle out — a
 *  soft shadow, a glow. `stops` are [where 0..1, colour]. */
export function radialCanvas(size: number, inner: number, stops: readonly (readonly [number, string])[]): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  if (g) {
    const r = g.createRadialGradient(size / 2, size / 2, inner, size / 2, size / 2, size / 2);
    for (const [at, colour] of stops) r.addColorStop(at, colour);
    g.fillStyle = r;
    g.fillRect(0, 0, size, size);
  }
  return c;
}
