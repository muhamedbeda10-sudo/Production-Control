"use client";

import { useCallback, useEffect, useLayoutEffect, type RefObject } from "react";

/**
 * A textarea that grows with what is typed: a long question wraps onto the
 * next line and stays in sight, instead of scrolling out of a one-line box.
 * It grows up to its CSS max-height, past which it scrolls inside.
 */
export function useAutoGrow(ref: RefObject<HTMLTextAreaElement | null>, value: string) {
  const fit = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    // scrollHeight holds the text and the padding; the borders come on top
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
  }, [ref]);

  // typed, pasted, dictated, or put back by a button — and back to one line once sent
  useLayoutEffect(fit, [fit, value]);

  // a narrower window or panel wraps the same words onto more lines
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let width = el.clientWidth;
    const watch = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      fit();
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [ref, fit]);
}
