"use client";

import { useEffect, useRef } from "react";
import { formatDate } from "@/lib/domain/format";
import { factoryClockHHMM, factoryDayISO } from "@/lib/domain/dates";

/** When a printout was printed, on the factory clock: "Tue 10 Nov · 14:32".
 *  Read again just before printing, so a page left open since the morning
 *  still prints the moment it went to paper. Written straight into the DOM:
 *  it is print-only, so the server's render and the browser's never differ. */
export function PrintStamp() {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const stamp = () => {
      if (!el.current) return;
      const now = new Date();
      el.current.textContent = `Printed ${formatDate(factoryDayISO(now), now)} · ${factoryClockHHMM(now)}`;
    };
    stamp();
    window.addEventListener("beforeprint", stamp);
    return () => window.removeEventListener("beforeprint", stamp);
  }, []);
  return <div ref={el} className="report-stamp tabnum" />;
}
