"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Button, type IconProp } from "@/components/primitives";
import { DelayNoteModal, type NoteRow } from "@/components/report/DelayNoteModal";
import { LateDays } from "@/components/flow/parts";
import { formatFigure } from "@/lib/domain/format";
import type { ProductLine } from "@/lib/domain/lines";
import { traceHref } from "@/lib/domain/links";
import type { BoardRow, HeldAt } from "@/lib/domain/orderBoard";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";

/** One order's page (#1256): the list of the orders waiting where it waits beside it; its name and actions; then what
 *  finishes it (`overview`), or the record its button opened (papers, plan rows, parts map, closing rows). */
export interface OrderPanel { key: string; label: string; icon?: IconProp; title: string; body: ReactNode }
export interface OrderFrame {
  line: ProductLine; d: PageDay; overview: ReactNode;
  group: { key: HeldAt; label: string; rows: BoardRow[] } | null;
  /** The delayed order a delay note can be written for. */
  note: NoteRow | null;
}

export function OrderShell({ frame, name, sub, marks, panels, start = null }: { frame: OrderFrame; name: string; sub: ReactNode; marks?: ReactNode; panels: readonly OrderPanel[]; /** The panel a link opens it on. */ start?: string | null }) {
  const { line, d, overview, group, note } = frame, router = useRouter();
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  const [noting, setNoting] = useState(false);
  const open = picked === undefined ? start : picked;
  const panel = panels.find((p) => p.key === open) ?? null;
  const all = dayHref(`/orders?line=${line}${group ? `#g-${group.key}` : ""}`, d);
  const main = (
    <div className="flex flex-col gap-6 min-w-0">
      <div className="fl-bar fl-order-head">
        <div className="min-w-0"><div className="flex flex-wrap items-center gap-x-2.5 gap-y-1"><h1 className="select-all">{name}</h1>{marks}</div><div className="fl-muted">{sub}</div></div>
        <div className="fl-end no-print">
          {!group && <Link className="hd-btn btn-lg hd-btn-plain" href={all}>All orders</Link>}
          {panels.map((p) => <Button key={p.key} icon={p.icon} aria-pressed={p === panel} title={p.title} onClick={() => setPicked(p === panel ? null : p.key)}>{p.label}</Button>)}
          {note && <Button variant="primary" onClick={() => setNoting(true)}>Write a delay note</Button>}
        </div>
      </div>
      {panel ? <><button type="button" className="fl-link self-start" onClick={() => setPicked(null)}>Back to what finishes it</button>{panel.body}</> : overview}
      {noting && note && <DelayNoteModal day={d.day} row={note} onClose={() => setNoting(false)} onSaved={() => { setNoting(false); router.refresh(); }} />}
    </div>
  );
  if (!group) return main;
  return (
    <div className="fl-with-rail" data-wide>
      <nav className="fl-rail no-print" aria-label={`Orders held at ${group.label.toLowerCase()}`}>
        <div className="fl-bar justify-between px-3 py-2.5 border-b bg-surface-2"><b>{group.label}, {formatFigure(group.rows.length)} order{group.rows.length === 1 ? "" : "s"}</b><Link className="fl-link" href={all}>Back to all</Link></div>
        {group.rows.map((r) => (
          <Link key={`${r.mo}|${r.months[0] ?? ""}`} prefetch={false} className="fl-rail-item" href={dayHref(traceHref({ mo: r.mo, line }), d)} aria-current={r.mo === name ? "page" : undefined}>
            <b>{r.mo}</b><span className="fl-small text-end"><LateDays days={r.daysLate} /></span>
            <span className="fl-muted">{r.heldPart || r.bom}</span><span className="fl-muted">{formatFigure(r.left)} left of {formatFigure(r.required)}</span>
          </Link>
        ))}
      </nav>
      {main}
    </div>
  );
}
