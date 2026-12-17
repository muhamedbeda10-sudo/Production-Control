"use client";

import { Fragment, useState } from "react";
import { ChevronDown, ChevronRight, Puzzle } from "lucide-react";
import { EmptyState, Segmented } from "@/components/primitives";
import { ErrorState, TableFrame } from "@/components/DataTable";
import { PartsStateBadge } from "@/components/PartsStateBadge";
import { StageCell } from "@/components/TraceCells";
import { NO_PARTS_NOTE, OutsideNote, WaitCell, openWithoutParts, usePartsData, type PartsOf, type Summed } from "@/components/OrderPartsModal";
import { progressGrid, partsState, type GridRow } from "@/lib/tracking/orderPartsSummary";
import { formatDate, formatQty } from "@/lib/domain/format";
import { morePcs } from "@/lib/domain/rules/stageWaits";
import type { ProductLine } from "@/lib/domain/lines";
import { SHOT_BLAST } from "@/lib/domain/terms";

// Trace's Progress tab (#1172, Beda 17-12: "one table", the same on all three lines): a row per component, a column per
// stage (done of needed), what it waits on and its state; a click on a component unfolds its parts (pieces at each stage,
// the pieces short for the next unit). The figures are the Parts window's (the engine's blocks, a BoM's summed); the grid
// is laid out by `progressGrid` (lib/tracking/orderPartsSummary.ts).

type Show = "all" | "left";

/** A stage's word in a column head. */
const SHORT: Record<string, string> = { Cutting: "Cut", Bending: "Bend", Pressing: "Press", Welding: "Weld", "Shot Blasting": SHOT_BLAST, Painting: "Paint" };

function Grid({ block, show }: { block: Summed; show: Show }) {
  const { stages, rows } = progressGrid(block.b);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const shown = show === "left" ? rows.filter((r) => r.state !== "done") : rows;
  const toggle = (c: string) => setOpen((o) => { const n = new Set(o); if (n.has(c)) n.delete(c); else n.add(c); return n; });
  if (!shown.length) return <EmptyState compact icon={Puzzle} title={show === "left" ? "Nothing left to make" : "No components on the plan"} />;
  const span = stages.length + 3;
  return (
    <TableFrame enlarge={false}>
      {/* lined up here (data-align-off): a stage's figure and its bar centred under its head */}
      <table className="w-full text-sm border-collapse" data-align-off>
        <caption className="sr-only">Each component at each stage</caption>
        <thead>
          <tr>
            <th scope="col" className="px-3 py-2 text-left">Component</th>
            {stages.map((s) => <th key={s} scope="col" data-align="mid" className="px-3 py-2 text-center whitespace-nowrap" title={s}>{SHORT[s] ?? s}</th>)}
            <th scope="col" className="px-3 py-2 text-left" title="Units the stage before made that the next stage can work now, or the stage and the parts it waits on">Waits on</th>
            <th scope="col" data-align="mid" className="px-3 py-2 text-center">State</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((r) => <Row key={r.component} r={r} stages={stages} show={show} open={open.has(r.component)} onToggle={() => toggle(r.component)} span={span} />)}
        </tbody>
      </table>
    </TableFrame>
  );
}

function Row({ r, stages, show, open, onToggle, span }: { r: GridRow; stages: string[]; show: Show; open: boolean; onToggle: () => void; span: number }) {
  // "What is left" hides the parts with nothing left at any stage too (#1195), as it hides the components done
  const parts = show === "left" ? r.parts.filter((p) => Object.values(p.cells).some((c) => c.left > 0)) : r.parts;
  const has = parts.length > 0;
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <Fragment>
      <tr className={`trace-mo ${has ? "cursor-pointer" : ""}`} onClick={has ? onToggle : undefined}>
        <th scope="row" className="px-3 py-1.5 text-left font-bold whitespace-nowrap">
          {has ? (
            <button type="button" className="inline-flex items-center gap-1 hover:underline" aria-expanded={open} onClick={(e) => { e.stopPropagation(); onToggle(); }} title={open ? "Hide its parts" : "Show its parts"}>
              <Chevron size={14} aria-hidden />{r.component}<span className="text-xs text-muted font-normal">· {parts.length} part{parts.length === 1 ? "" : "s"}</span>
            </button>
          ) : <span className="ps-[18px]">{r.component}</span>}
        </th>
        {r.allDone
          ? <td colSpan={stages.length} className="px-3 py-1.5 text-center text-ok-fg font-semibold tabnum">All stages done · {formatQty(r.allDone.done)}/{formatQty(r.allDone.plan)}</td>
          : stages.map((s) => { const c = r.cells[s]; return c ? <StageCell key={s} done={c.done} of={c.plan} /> : <td key={s} className="px-3 py-1.5 text-center text-muted" title="Not on its route">—</td>; })}
        <td className="px-3 py-1.5 text-xs"><WaitCell w={r.wait} /></td>
        <td className="px-3 py-1.5 text-center"><PartsStateBadge state={r.state} /></td>
      </tr>
      {open && parts.map((p) => {
        const name = `${p.no !== null ? `#${p.no} ` : ""}${p.name || "—"}`;
        const missing = Object.values(p.cells).some((c) => c.missing);
        const left = Math.max(0, ...Object.values(p.cells).map((c) => c.left));
        const done = Object.values(p.cells).some((c) => c.done > 0) ? 1 : 0;
        const short = Object.entries(p.cells).filter(([, c]) => c.missing && (c.next ?? 0) > 0).map(([s, c]) => `${morePcs(c.next ?? 0, formatQty)} at ${s}`);
        return (
          <tr key={`${r.component}|${p.no ?? p.name}|${p.perUnit}`} className="trace-sub text-xs">
            <td className="px-3 py-1.5 ps-9 whitespace-nowrap"><span aria-hidden>↳ </span>{name}<span className="text-muted"> · ×{formatQty(p.perUnit)}{!p.key && " · not key"}</span></td>
            {r.allDone ? <td colSpan={stages.length} /> : stages.map((s) => { const c = p.cells[s]; return c ? <StageCell key={s} done={c.done} of={c.plan} title="Pieces done / needed" /> : <td key={s} className="px-3 py-1.5 text-center text-muted">—</td>; })}
            <td className={`px-3 py-1.5 ${short.length ? "text-bad-fg font-semibold" : "text-muted"}`} title="This part holds the next whole unit back: the stage counts it only when these pieces are made">{short.length ? `Holds the next unit: ${short.join(" · ")}` : "—"}</td>
            <td className="px-3 py-1.5 text-center"><PartsStateBadge state={partsState({ left, done, missing })} /></td>
          </tr>
        );
      })}
      {open && !parts.length && <tr className="trace-sub"><td colSpan={span} className="px-3 py-1.5 ps-9 text-xs text-muted">No part lines.</td></tr>}
    </Fragment>
  );
}

export function TraceProgress({ line, of }: { line: ProductLine; of: PartsOf }) {
  const { data, retry } = usePartsData(line, of);
  const [show, setShow] = useState<Show>("all");
  if (data === null) return <p className="text-sm text-muted p-3" role="status">Reading the progress…</p>;
  if ("error" in data) return <ErrorState title="The progress could not be read" detail={data.error} onRetry={retry} />;
  const blocks = data.kind === "mo" ? data.blocks : data.total ? [data.total] : [];
  if (!blocks.length) return <EmptyState icon={Puzzle} title={data.kind === "mo" ? "This MO is not on the plan" : "This BoM has no MO on the plan"} hint="Its papers are on the Papers tab." />;
  const noParts = !blocks.some(({ t }) => t.partLines) && blocks.some(({ b }) => openWithoutParts(b));
  return (
    <section className="flex flex-col gap-2" aria-label="Progress">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Segmented<Show> label="Show" value={show} onChange={setShow} options={[{ value: "all", label: "Everything" }, { value: "left", label: "What is left" }]} />
        <span className="text-xs text-muted">{data.kind === "bom" ? `every MO of this BoM summed · ` : ""}{data.countedTo ? `papers to ${formatDate(data.countedTo)}` : ""}</span>
      </div>
      {blocks.map((b) => (
        <div key={b.b.key} className="flex flex-col gap-1">
          {blocks.length > 1 && <h3 className="text-sm font-semibold">{b.b.month} plan · {formatQty(b.b.plannedQty)}</h3>}
          <Grid block={b} show={show} />
          <OutsideNote block={b.b} />
        </div>
      ))}
      {noParts && <p className="text-fine text-muted">{NO_PARTS_NOTE}</p>}
    </section>
  );
}
