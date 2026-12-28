"use client";

import { Button, Loading, Notice } from "hadi-ui";
import { FactoryMap } from "@/components/pages/plans/FactoryMap";
import { formatDayShort } from "@/lib/domain/format";
import { LINE_NAME, type ProductLine } from "@/lib/domain/lines";
import type { MapLine } from "@/lib/tracking/factoryMap";
import { Shown } from "./Shown";
import { useRead } from "./useRead";

/** The map of the stations in the chat (#1419), as Plans draws it: a card a station where the chat is narrow. */
export default function StationMap({ day, line }: { day: string; line: ProductLine | null; bare: boolean }) {
  const { data, error, again } = useRead<MapLine[]>(`map=${day}${line ? `&line=${line}` : ""}`);
  if (!data) return error ? <Notice tone="danger">{error} <Button onClick={again}>Try again</Button></Notice> : <Loading rows={8} />;
  return <Shown title={`Where work waits, ${formatDayShort(day)}`}>{data.map((m) => <div key={m.line} className="new-shown-map"><h3>{LINE_NAME[m.line]}</h3><FactoryMap map={[m]} line={m.line} phone d={null} /></div>)}</Shown>;
}
