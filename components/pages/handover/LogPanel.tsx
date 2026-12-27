"use client";

import { useEffect, useRef, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Badge, Button, Empty, Facts, Field, Link, Section, SidePanel, Textarea, useConfirm } from "hadi-ui";
import { addCloseoutNote, deleteCloseoutNote, updateCloseoutNote } from "@/app/handover/actions";
import { reasonNotes, type CloseoutEntryView, type CloseoutNoteView } from "@/lib/domain/closeout";
import { formatDateTime, formatDayShort, formatFigure } from "@/lib/domain/format";
import { LINE_NAME, resolveLine } from "@/lib/domain/lines";
import { orderHref, traceHref } from "@/lib/domain/links";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import type { Steps } from "@/components/pages/useSteps";
import { daysOf, type LogLine, type Send } from "./LogView";

const NONE = "–";
/** A note being typed: kept while the panel is shut, on another row or another page of the list. */
export interface Draft { at: number | "new"; text: string }
type Action = { label: string; icon?: React.ReactNode; onSelect: () => void };

/** One line of the closing log: what it is, its notes, and the rows it adds up. */
export function LogPanel({ line: l, steps, draft, onDraft, d, canEdit, busy, send, actions, onEditRow, onRemove, onClose }: {
  line: LogLine; steps: Steps; draft: Draft | null; onDraft: (x: Draft | null) => void; d: PageDay; canEdit: boolean; busy: boolean; send: Send; actions: readonly (Action | "line" | object)[]; onEditRow: (r: CloseoutEntryView) => void; onRemove: (rows: CloseoutEntryView[]) => void; onClose: () => void;
}) {
  const e = l.head, line = resolveLine(e.line), orders = [...new Set(l.rows.map((r) => r.mo).filter((m): m is string => !!m))];
  return (
    <SidePanel panelKey={String(l.id)} steps={steps} title={`${e.product}, ${formatFigure(l.qty)} piece${l.qty === 1 ? "" : "s"}`} sub={`${LINE_NAME[line]}, ${daysOf(l)}`} onClose={onClose}
      actions={canEdit && <>{actions.filter((a): a is Action => typeof a === "object" && "label" in a).map((a) => <Button key={a.label} icon={a.icon} disabled={busy} onClick={a.onSelect}>{a.label}</Button>)}<Button variant="danger" icon={<Trash2 size={16} aria-hidden />} disabled={busy} onClick={() => onRemove(l.rows)}>Delete</Button></>}>
      <Facts items={[
        { label: "Order", value: orders.length ? orders.map((mo) => <div key={mo}><Link href={dayHref(traceHref({ mo, line }), d)}>{mo}</Link></div>) : "No order named" },
        { label: "BoM", value: e.bom.boms.length ? <>{e.bom.boms.map((b) => <div key={b}><Link href={dayHref(orderHref({ bom: b, line }), d)}>{b}</Link></div>)}{e.bom.boms.length > 1 && <span className="hd-muted">The SOI has several; the row does not say which.</span>}</> : NONE },
        { label: "SOI", value: e.soi ?? NONE },
        { label: "FG code", value: e.fgCode ? <>{e.fgCode}{e.fgGuessed && <> <Badge tone="warning">Check it</Badge></>}</> : NONE },
        { label: "ERP number", value: e.closeoutMo || "Not typed yet" },
        { label: "State", value: e.status },
      ]} />
      <Notes line={l} draft={draft} onDraft={onDraft} canEdit={canEdit} busy={busy} send={send} />
      {l.rows.length > 1 && (
        <Section level={3} title={`Its ${l.rows.length} closings`} note="The ERP number and the state are written to them all">
          <ul className="new-moved">{l.rows.map((r) => (
            <li key={r.id}><div className="new-ask"><span>{formatDayShort(r.dateISO)}: <b>{formatFigure(r.qty)}</b>{r.mo && <span className="hd-muted"> {r.mo}</span>}{r.by && <span className="hd-muted">, {r.by}</span>}</span>
              {canEdit && <span className="new-answers"><Button variant="quiet" icon={<Pencil size={16} aria-hidden />} disabled={busy} onClick={() => onEditRow(r)}>Edit</Button><Button variant="quiet" icon={<Trash2 size={16} aria-hidden />} aria-label={`Delete the closing of ${formatDayShort(r.dateISO)}`} disabled={busy} onClick={() => onRemove([r])} /></span>}</div></li>
          ))}</ul>
        </Section>
      )}
    </SidePanel>
  );
}

/** The notes, the newest first: what the ERP said and what was done. One is written, rewritten (it keeps its time and
 *  author) or deleted. */
function Notes({ line: l, draft, onDraft, canEdit, busy, send }: { line: LogLine; draft: Draft | null; onDraft: (x: Draft | null) => void; canEdit: boolean; busy: boolean; send: Send }) {
  const [at, setAt] = useState<number | "new" | null>(draft?.at ?? null), [text, setText] = useState(draft?.text ?? ""), [trail, setTrail] = useState(false), [confirm, dialog] = useConfirm();
  const was = typeof at === "number" ? l.notes.find((n) => n.id === at)?.text ?? "" : "", changed = at !== null && text.trim() !== was;
  const own = reasonNotes(l.notes), auto = l.notes.filter((n) => n.auto), keep = useRef(onDraft);
  useEffect(() => { keep.current = onDraft; });
  useEffect(() => { keep.current(changed && at !== null ? { at, text } : null); }, [changed, at, text]);
  const open = (n: CloseoutNoteView | "new") => { setAt(n === "new" ? n : n.id); setText(n === "new" ? "" : n.text); }, shut = () => { setAt(null); setText(""); };
  const save = () => void (at === "new" ? send(addCloseoutNote, { id: String(l.head.id), text: text.trim() }, "Note saved.", shut) : send(updateCloseoutNote, { noteId: String(at), text: text.trim() }, "Note saved.", shut));
  const remove = async (n: CloseoutNoteView) => { if (await confirm({ title: "Delete this note?", body: n.text, confirm: "Delete the note", danger: true })) await send(deleteCloseoutNote, { noteId: String(n.id) }, "Note deleted."); };
  const box = <div className="new-change"><Field label={at === "new" ? "New note" : "The note"}><Textarea autoFocus dir="auto" rows={3} value={text} onChange={(e) => setText(e.target.value)} /></Field><div className="new-actions"><Button disabled={busy} onClick={shut}>Cancel</Button><Button variant="main" busy={busy} disabled={!text.trim() || !changed} onClick={save}>Save the note</Button></div></div>;
  return (
    <Section level={3} title="Notes" end={canEdit && at === null && <Button icon={<Plus size={16} aria-hidden />} onClick={() => open("new")}>Add a note</Button>}>
      {dialog}
      {at === "new" && box}
      {!own.length && at === null && <Empty title="No note yet">What the ERP said and what was done go here.</Empty>}
      <ul className="new-moved">{[...own, ...(trail || auto.some((n) => n.id === at) ? auto : [])].map((n) => (
        <li key={n.id}>{at === n.id ? box : <>
          <span className="new-words" dir="auto">{n.blockedItem && <Badge tone="danger">{n.blockedItem}</Badge>} {n.text}</span>
          <div className="new-ask"><span className="hd-muted">{formatDateTime(n.atISO)}{n.by && `, ${n.by}`}</span>
            {canEdit && at === null && <span className="new-answers"><Button variant="quiet" icon={<Pencil size={16} aria-hidden />} aria-label="Rewrite this note" disabled={busy} onClick={() => open(n)} /><Button variant="quiet" icon={<Trash2 size={16} aria-hidden />} aria-label="Delete this note" disabled={busy} onClick={() => void remove(n)} /></span>}</div>
        </>}</li>
      ))}</ul>
      {auto.length > 0 && <button type="button" className="new-link" aria-expanded={trail} onClick={() => setTrail(!trail)}>{trail ? "Hide" : "Show"} {auto.length === 1 ? "the line" : `the ${formatFigure(auto.length)} lines`} the log wrote itself</button>}
    </Section>
  );
}
