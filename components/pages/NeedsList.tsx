"use client";

import type { ReactNode } from "react";
import { DataTable, Status, type Column } from "hadi-ui";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { NEED_STAGES, type NeedPart, type NeedRow, type NeedStage } from "@/lib/tracking/orderNeeds";
import { saysOf, type Expected } from "@/lib/tracking/orderSays";

const NONE = "–";
const TO: Record<NeedStage, string> = { Cut: "cut", Press: "press", Bend: "bend", Weld: "weld", Blast: "blast", Paint: "paint", Delivered: "deliver" };
const pct = (done: number, of: number) => `${of > 0 ? Math.min(100, Math.round((done / of) * 100)) : 0}%`;

/** What finishes an order: a row a component with its units through each stage, what it needs in words and the day it is
 *  expected; its parts unfold under it. The stage that holds a component is shaded. */
export function NeedsList({ rows, expected, ordered, note }: { rows: NeedRow[]; /** null = still being read. */ expected: Record<string, Expected> | null; ordered: number; note: ReactNode }) {
  const at = (r: NeedRow, s: NeedStage) => r.stages.find((x) => x.stage === s)?.done ?? null;
  const columns: Column<NeedRow>[] = [
    { id: "component", header: "Component", value: (r) => r.name, width: 125, pinned: true, cell: (r) => (
      <span className="new-two"><b>{r.name}</b>{(r.need !== ordered || r.parts.length > 0) && <span className="hd-muted">{[r.need !== ordered && `of ${formatFigure(r.need)}`, r.parts.length > 0 && `${formatFigure(r.parts.length)} part${r.parts.length === 1 ? "" : "s"}`].filter(Boolean).join(", ")}</span>}</span>) },
    ...NEED_STAGES.filter((s) => rows.some((r) => at(r, s) !== null)).map((s): Column<NeedRow> => ({ id: s, header: s, value: (r) => at(r, s), filterable: false, width: s === "Delivered" ? 112 : 98, cell: (r) => <StageUnits done={at(r, s)} need={r.need} holds={r.holds === s} /> })),
    { id: "needs", header: "What it needs", value: saysOf, filterable: false, width: 275, cell: (r) => <span className="new-two">{saysOf(r)}</span> },
    ...(!expected || Object.keys(expected).length ? [{ id: "expected", header: "Expected finish", value: (r: NeedRow) => expected?.[r.key]?.day ?? null, kind: "date" as const, filterable: false, width: 160, cell: (r: NeedRow) => (!expected ? (r.left > 0 ? <span className="hd-muted">Being worked out</span> : NONE) : expected[r.key] ? <Ends e={expected[r.key]} /> : NONE) }] : []),
  ];
  return <DataTable label="What finishes it" noun={{ one: "component", other: "components" }} zoom={false} columns={columns} rows={rows} rowKey={(r) => r.key} note={note}
    expand={(r) => (r.parts.length ? <Parts of={r} /> : <span className="hd-muted">Its parts are not recorded one by one.</span>)} />;
}

/** The parts of one component: the pieces made at each stage, and what the next unit still lacks. */
function Parts({ of }: { of: NeedRow }) {
  const columns: Column<NeedPart>[] = [
    { id: "part", header: "Part", value: (p) => p.label, width: 250, pinned: true },
    { id: "per", header: "In a unit", value: (p) => p.perUnit, kind: "number", width: 90 },
    ...NEED_STAGES.filter((s) => of.parts.some((p) => p.cells[s])).map((s): Column<NeedPart> => ({ id: s, header: s, value: (p) => p.cells[s]?.done ?? null, kind: "number", filterable: false, width: 100, cell: (p) => (p.cells[s] ? <>{formatFigure(p.cells[s].done)}<span className="hd-muted"> of {formatFigure(p.cells[s].plan)}</span></> : NONE) })),
    { id: "short", header: "For the next unit", value: shortWords, filterable: false, width: 200, cell: (p) => shortWords(p) || NONE },
  ];
  return <DataTable label={`Parts of ${of.name}`} noun={{ one: "part", other: "parts" }} zoom={false} columns={columns} rows={of.parts} rowKey={(p) => p.label} />;
}

function StageUnits({ done, need, holds }: { done: number | null; need: number; holds: boolean }) {
  if (done === null) return <span className="hd-muted">{NONE}</span>;
  return <span className="new-need" data-holds={holds ? "" : undefined} style={{ "--done": pct(done, need) } as React.CSSProperties}><b>{formatFigure(done)}</b><i aria-hidden />{holds && <span className="hd-sr">, held here</span>}</span>;
}
function Ends({ e }: { e: Expected }) {
  if (!e.day) return <span className="hd-muted" title={`Nothing recorded lately at ${(e.at ?? "a stage it still has to pass").toLowerCase()}, and it has no target`}>No pace</span>;
  return <span className="new-two"><b>{formatDayShort(e.day)}</b>{e.lateBy !== null && (e.lateBy > 0 ? <Status tone="danger">After its due day</Status> : <Status tone="success">In time</Status>)}{e.byTarget && <span className="hd-muted">by target</span>}</span>;
}
/** The pieces a part is short for the next unit, at its first stage that lacks them. */
function shortWords(p: NeedPart): string {
  const s = NEED_STAGES.find((x) => (p.cells[x]?.short ?? 0) > 0);
  return s ? `${formatFigure(p.cells[s]!.short)} more to ${TO[s]}` : "";
}
