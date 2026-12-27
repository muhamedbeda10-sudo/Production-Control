"use client";

import dynamic from "next/dynamic";
import { Loading } from "hadi-ui";

/** The charts' library is the heaviest part of the page: it comes once a chart is drawn, the figures around it first. */
export const LazyChart = dynamic(() => import("./Chart").then((m) => m.ReportChart), { ssr: false, loading: () => <div style={{ blockSize: 300 }}><Loading rows={6} label="Drawing the chart" /></div> });
/** A tree, which few reports have: its code comes only to those. */
export const LazyTree = dynamic(() => import("./Tree").then((m) => m.ReportTree));
