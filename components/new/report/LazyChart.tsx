"use client";

import dynamic from "next/dynamic";
import { Loading } from "hadi-next";

/** The charts' library is the heaviest part of the page: it comes once a chart is drawn, the figures around it first. */
export const LazyChart = dynamic(() => import("./Chart").then((m) => m.ReportChart), { ssr: false, loading: () => <div style={{ blockSize: 300 }}><Loading rows={6} label="Drawing the chart" /></div> });
