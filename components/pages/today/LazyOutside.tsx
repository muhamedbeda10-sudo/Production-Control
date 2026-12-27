"use client";

import dynamic from "next/dynamic";

/** Opened less often than the machines: it comes with its first use (docs/performance.md). */
export const OutsidePage = dynamic(() => import("./OutsidePage").then((m) => m.OutsidePage));
