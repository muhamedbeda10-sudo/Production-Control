"use client";

import { useEffect, useState } from "react";
import { Pause, Play } from "lucide-react";
import { Button, Loading, Notice } from "hadi-ui";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import type { ProductLine } from "@/lib/domain/lines";
import type { NeedRow } from "@/lib/tracking/orderNeeds";
import { movedByDay } from "@/lib/tracking/dayMoves";
import { needsOn, onlyKept, RECORDED_AS, stagesOf, type DayStage } from "@/lib/tracking/panelSays";
import { Bars, Card, StationGrid } from "./draw";
import { columnsOf, gridRowsOf } from "./OrderBody";
import { usePanelRead } from "./usePanelRead";

const STEP_MS = 900;

/** The order as each recorded day of the last weeks left it: dragged, or played from its first day. */
export function DaysView({ href, line, needs, ordered }: { href: string; line: ProductLine; needs: readonly NeedRow[]; ordered: number }) {
  const { data, error } = usePanelRead<{ days: string[]; rows: DayStage[] }>(href, "days"), [picked, setPicked] = useState<number | null>(null), [playing, setPlaying] = useState(false);
  const last = (data?.days.length ?? 1) - 1, at = Math.min(picked ?? last, last);
  useEffect(() => {
    if (!playing) return;
    const t = setTimeout(() => { if (at >= last) setPlaying(false); else setPicked(at + 1); }, STEP_MS);
    return () => clearTimeout(t);
  }, [playing, at, last]);
  if (error && !data) return <Notice tone="danger">{error}</Notice>;
  if (!data) return <Loading rows={4} />;
  if (data.days.length < 2) return <Notice tone="info">Only one recorded day holds this order, so there is nothing to play yet.</Notice>;
  const kept = onlyKept(needs, data.rows), day = data.days[at], rows = needsOn(kept, line, data.rows.filter((r) => r.day === day)), stages = stagesOf(kept), gone = stagesOf(needs).filter((s) => !stages.includes(s)), held = rows.filter((r) => r.stages.length).sort((a, b) => b.left / b.need - a.left / a.need)[0];
  const moved = movedByDay(data.days, data.rows), shown = data.days.slice(-14), from = data.days.length - shown.length;
  return (
    <>
      <Card title="The order day by day" note="drag it, or press play">
        <div className="thing-days">
          <Button icon={playing ? <Pause size={17} aria-hidden /> : <Play size={17} aria-hidden />} onClick={() => { if (!playing && at >= last) setPicked(0); setPlaying(!playing); }}>{playing ? "Stop" : "Play"}</Button>
          <input type="range" min={0} max={last} value={at} aria-label="Day" aria-valuetext={formatDayShort(day)} onChange={(e) => { setPlaying(false); setPicked(Number(e.target.value)); }} />
          <b>{formatDayShort(day)}</b>
        </div>
      </Card>
      <Card title={`As it stood on ${formatDayShort(day)}`} note={`units out of ${formatFigure(ordered)}`}><StationGrid of={ordered} columns={columnsOf(stages)} rows={gridRowsOf(rows, stages)} main={held?.left ? held.key : null} />{gone.length > 0 && <p className="thing-note">{gone.map((s) => RECORDED_AS[s]).join(" and ")} is not kept day by day.</p>}</Card>
      <Card title="Units moved each day" note="all its parts, at every station"><Bars unit="units moved" high={90} rows={shown.map((x, i) => ({ label: x.slice(8), n: moved[from + i] }))} now={at - from} onPick={(i) => { setPlaying(false); setPicked(from + i); }} /></Card>
    </>
  );
}
