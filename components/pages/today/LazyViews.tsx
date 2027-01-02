"use client";

import dynamic from "next/dynamic";

/** Opened less often than the machines: it comes with its first use (docs/performance.md). */
/** Each view of Today is its own code. */
export const FactoryPage = dynamic(() => import("./FactoryPage").then((m) => m.FactoryPage));
export const ThingsNow = dynamic(() => import("./FactoryPage").then((m) => m.ThingsNow));
export const RecordAsks = dynamic(() => import("./FactoryPage").then((m) => m.RecordAsks));
export const MachinesPage = dynamic(() => import("./MachinesPage").then((m) => m.MachinesPage));
export const OutsidePage = dynamic(() => import("./OutsidePage").then((m) => m.OutsidePage));
