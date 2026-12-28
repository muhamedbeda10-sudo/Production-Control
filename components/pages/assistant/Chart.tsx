"use client";

import { AiChart } from "@/components/AiChart";
import { ChartPalette, FramelessChart } from "@/components/AiChartFrame";
import type { ChartSeen } from "@/lib/domain/assistant/answer";
import { Shown } from "./Shown";
import "@/components/charts/charts.css";

/** A chart of the chat, drawn by the app's own kit (#1419). */
export default function Chart({ title, input }: { title: string; input: string }) {
  return <Shown title={title}><FramelessChart.Provider value><AiChart source={input} /></FramelessChart.Provider></Shown>;
}

/** The charts of an Excel file, in the file's own colours. */
export function SheetCharts({ charts }: { charts: readonly ChartSeen[] }) {
  return <>{charts.map((c) => <ChartPalette.Provider key={c.input} value={c}><div className="made-file-chart"><Titled input={c.input} />{c.cut && <p className="made-file-note">A part of it is drawn here. The file has it whole.</p>}</div></ChartPalette.Provider>)}</>;
}
const Titled = ({ input }: { input: string }) => <><b dir="auto">{String((JSON.parse(input) as { title: string }).title)}</b><div><FramelessChart.Provider value><AiChart source={input} /></FramelessChart.Provider></div></>;
