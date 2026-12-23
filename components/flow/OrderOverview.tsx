import Link from "next/link";
import { Figure, FlowHead } from "@/components/flow/parts";
import { NeedsTable } from "@/components/flow/NeedsTable";
import { componentName } from "@/lib/domain/componentName";
import { formatDate, formatDayShort, formatFigure } from "@/lib/domain/format";
import { LINE_WORD, type ProductLine } from "@/lib/domain/lines";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import type { OneOrder } from "@/lib/server/oneOrder";
import { lateHow } from "@/lib/domain/orderBoard";
import { orderHow, type OrderFiguresIn } from "@/lib/domain/orderFigures";
import { CLOSING_FROM } from "@/lib/tracking/closingFeed";
import { noteSaysDone, type DelayRow } from "@/lib/tracking/delays";
import { NO_PARTS_NOTE } from "@/lib/domain/trackerView";

/** What finishes one order (#1256): its figures, each component's way to the end, its delay notes and its handover. */
export function OrderOverview({ line, d, one, f, notes }: { line: ProductLine; d: PageDay; one: OneOrder | null; f: OrderFiguresIn; notes: readonly DelayRow[] | null }) {
  const row = one?.rows.length === 1 && notes ? one.rows[0] : null, h = one?.handover;
  const how = orderHow(line, f);
  // a meter box's hinge covers are three a box: such a row counts its pieces
  const inPieces = !!one && one.needs.some((r) => r.need > f.ordered);
  const mine = (notes ?? []).filter((n) => n.noteId !== null).reverse(), last = mine[0];
  const noParts = !!one && one.needs.some((r) => r.holds) && !one.needs.some((r) => r.parts.length);
  return <>
    <div className="fl-order-figs">
      <Figure value={formatFigure(f.ordered)} label="ordered" how={how.ordered} />
      <Figure value={formatFigure(f.finished)} label="finished" how={how.finished} tone={f.finished > 0 ? "fl-made" : ""} />
      <Figure value={f.delivered === null ? "–" : formatFigure(f.delivered)} label={f.delivered === null ? "delivery not recorded" : "delivered"} how={how.delivered} tone={f.delivered ? "fl-made" : f.delivered === null ? "fl-muted" : ""} />
      <Figure value={formatFigure(f.left)} label="left" how={how.left} tone={f.left > 0 ? "fl-warn" : ""} />
      {row && (row.daysLate !== null
        ? <Figure value={`${formatFigure(row.daysLate)} day${row.daysLate === 1 ? "" : "s"}`} label={`late, due ${formatDayShort(row.due!)}`} how={lateHow(row.due!, d.day)} tone="fl-late" />
        : <Figure value={row.due ? formatDayShort(row.due) : "–"} label={row.due ? "due" : "no due day"} />)}
    </div>
    {one && one.needs.length > 0 && (
      <section className="fl-section gap-2">
        <FlowHead title={one.finish.title} sub={one.finish.sub} />
        <NeedsTable rows={one.needs} />
        <p className="fl-small fl-muted">
          Units out of {formatFigure(f.ordered)}{inPieces && "; a part made more than once a unit counts its pieces"}.{one.outside.map((x) => ` ${componentName(x.name)} comes from outside: ${formatFigure(x.done)} supplied.`)}
          {` Papers counted to ${formatDate(one.countedTo && one.countedTo < d.day ? one.countedTo : d.day)}`}{one.countedTo && one.countedTo > d.day ? `, deliveries on the MTR to ${formatDate(one.countedTo)}.` : "."}{noParts && ` ${NO_PARTS_NOTE}`}
        </p>
      </section>
    )}
    <div className="fl-pair" data-one={mine.length === 0 || undefined}>
      {notes && (
        <section className="fl-section">
          {mine.length === 0 ? <p className="fl-muted">No delay note on this order yet.</p> : <FlowHead small title="Delay notes" />}
          {mine.length > 0 && (
            <dl className="fl-facts">
              {mine.map((n) => [
                <dt key={`${n.id}t`} className="fl-muted">{n.noted ? formatDayShort(n.noted) : "–"}</dt>,
                <dd key={n.id} title={n.by ? `By ${n.by}` : undefined}>
                  <b>{n.reason || n.action}</b>{n.reason && n.action && <div>{n.action}</div>}
                  {n.expected && <div className="fl-muted">Expected {formatDayShort(n.expected)}</div>}
                </dd>,
              ])}
            </dl>
          )}
          {last && f.left > 0 && noteSaysDone(last) && <p className="fl-alert mt-2">The last note says done, but {formatFigure(f.left)} unit{f.left === 1 ? " is" : "s are"} still open. Correct the note or record the missing papers.</p>}
        </section>
      )}
      {h && (
        <section className="fl-section">
          <FlowHead small title="Handover" />
          <dl className="fl-facts">
            <dt className="fl-muted">Painted</dt><dd><b>{h.painted || "Nothing yet"}</b></dd>
            <dt className="fl-muted">On the MTR</dt>
            <dd>{h.sets === null ? <span className="fl-muted">Not recorded for the {LINE_WORD[line]}</span> : <><b>{formatFigure(h.sets)} full set{h.sets === 1 ? "" : "s"}</b>{h.inArea && <div className="fl-muted">Finished and still in our area: {h.inArea}</div>}</>}</dd>
            <dt className="fl-muted">Closing</dt>
            <dd>
              {h.waiting > 0 ? <Link className="fl-link" href={`${dayHref("/handover", d)}#to-log`}>{formatFigure(h.waiting)} to log</Link> : <b>{h.closed.rows ? `${formatFigure(h.closed.done)} of ${formatFigure(h.closed.rows)} closed` : "Nothing waiting"}</b>}
              {!h.closed.rows && <div className="fl-muted">What was finished before {formatDayShort(CLOSING_FROM)} closed on the old log</div>}
            </dd>
          </dl>
        </section>
      )}
    </div>
  </>;
}
