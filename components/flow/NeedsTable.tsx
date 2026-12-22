"use client";

import { Fragment, useState } from "react";
import { FlowTable, StageBar } from "@/components/flow/parts";
import { formatFigure, formatQty } from "@/lib/domain/format";
import { morePcs } from "@/lib/domain/rules/stageWaits";
import { NEED_STAGES, type NeedRow } from "@/lib/tracking/orderNeeds";

/** One order's components, a column per stage: units through it over a bar, the stage that holds the component amber,
 *  and what it needs next; a press unfolds its parts, in pieces. */
export function NeedsTable({ rows }: { rows: readonly NeedRow[] }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const toggle = (k: string) => setOpen((o) => { const n = new Set(o); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const stages = NEED_STAGES.filter((s) => rows.some((r) => r.stages.some((x) => x.stage === s)));
  return (
    <FlowTable label="Each component at each stage">
      <thead><tr><th scope="col">Component</th>{stages.map((s) => <th key={s} scope="col">{s}</th>)}<th scope="col">What it needs</th></tr></thead>
      <tbody>
        {rows.map((r) => {
          const on = open.has(r.key), n = r.parts.length;
          return (
            <Fragment key={r.key}>
              <tr data-press={n > 0 || undefined} data-open={on || undefined} onClick={n ? () => toggle(r.key) : undefined}>
                <td className="whitespace-nowrap">
                  <b>{r.name}</b>
                  {n > 0 && <span className="fl-sub"><button type="button" className="underline underline-offset-2" aria-expanded={on} onClick={(e) => { e.stopPropagation(); toggle(r.key); }}>{formatFigure(n)} part{n === 1 ? "" : "s"}</button></span>}
                </td>
                {stages.map((s) => {
                  const at = r.stages.find((x) => x.stage === s);
                  // a component finished at every stage is listed without them (the engine folds them in one)
                  if (!at) return <td key={s} className="fl-muted" title={r.stages.length ? "Not on its route" : "Finished"}>{r.stages.length ? "–" : ""}</td>;
                  return <td key={s}><span className="fl-cell" data-holds={r.holds === s || undefined} title={`${formatFigure(at.done)} of ${formatFigure(r.need)}`}><b className="fl-cell-top">{formatFigure(at.done)}</b><StageBar done={at.done} of={r.need} /></span></td>;
                })}
                <td className={`min-w-56 ${r.holds ? "fl-warn font-semibold" : "fl-muted"}`}>{r.words}</td>
              </tr>
              {on && r.parts.map((p) => {
                const short = Object.values(p.cells).find((c) => c.short > 0);
                return (
                  <tr key={`${r.key}|${p.label}|${p.perUnit}`} data-open>
                    <td className="ps-4! fl-small"><span aria-hidden>↳ </span>{p.label}<span className="fl-muted"> × {formatQty(p.perUnit)}{!p.key && ", not key"}</span></td>
                    {stages.map((s) => { const c = p.cells[s]; return <td key={s} className="fl-small" title="Pieces made of needed">{c ? <>{formatQty(c.done)}<span className="fl-muted">/{formatQty(c.plan)}</span></> : <span className="fl-muted">–</span>}</td>; })}
                    <td className={`fl-small ${short ? "fl-warn font-semibold" : "fl-muted"}`}>{short ? `${morePcs(short.short, formatQty)} for the next unit` : ""}</td>
                  </tr>
                );
              })}
            </Fragment>
          );
        })}
      </tbody>
    </FlowTable>
  );
}
