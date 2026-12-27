"use client";

import { ArrowRight } from "lucide-react";
import { Button, Link } from "hadi-ui";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { traceHref } from "@/lib/domain/links";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import { fitWords, type Fit } from "@/lib/tracking/looseFits";
import type { OutsideRow } from "@/lib/tracking/outsideGroups";
import "./loose.css";

/** The pieces no order takes, a row a card (#1398): what is left over and from which paper, then an arrow to the nearest
 *  BoM whose open orders still need it. A row that is over whole is put there by its own fix, which shows what moves
 *  before it is saved. Those with a place come first. */
export function LooseList({ rows, d, onPut }: { rows: readonly OutsideRow[]; d: PageDay; onPut?: (r: OutsideRow, f: Fit) => void }) {
  const treeOf = (r: OutsideRow, bom: string) => dayHref(`${traceHref({ bom, line: r.line })}&as=tree`, d);
  return (
    <ul className="loose">{[...rows].sort((a, b) => Number(!!b.fits?.length) - Number(!!a.fits?.length)).map((r) => {
      const [to, ...more] = r.fits ?? [];
      return (
        <li key={r.id} data-to={to ? "" : undefined}>
          <div className="loose-from">
            <b className="loose-n">{formatFigure(r.n)}</b>
            <span>{r.unit ? <Link href={treeOf(r, r.unit)}><b>{r.unit}</b></Link> : <b>No BoM written</b>}
              <Link href={`/records?view=rows&day=${r.day}${r.recording === null ? "" : `&paper=${r.recording}`}&row=${r.id}`}>{formatDayShort(r.day)}, {r.shift.toLowerCase()}</Link>
              <span className="loose-quiet">{[r.stage, r.machine].filter(Boolean).join(", ")}</span></span>
          </div>
          <ArrowRight size={20} aria-hidden />
          {to ? (
            <div className="loose-to">
              <span><Link href={treeOf(r, to.bom)}><b>{to.bom}</b></Link> needs <b>{formatFigure(to.left)}</b></span>
              <span className="loose-quiet">{fitWords(to)}</span>
              {more.length > 0 && <span className="loose-quiet">Or {more.map((f, i) => <span key={f.bom}>{i > 0 && ", "}<Link href={treeOf(r, f.bom)}>{f.bom}</Link></span>)}</span>}
              {r.whole ? onPut && r.entry && <Button onClick={() => onPut(r, to)}>Put it there</Button> : <span className="loose-quiet">The rest of its row is on an order</span>}
            </div>
          ) : <div className="loose-quiet">No open order takes it</div>}
        </li>);
    })}</ul>
  );
}
