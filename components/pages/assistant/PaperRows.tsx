"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { Button, Field, NumberInput, Proposal, Select, TextInput } from "hadi-ui";
import type { CardShown } from "@/lib/domain/assistant/changes";
import { EDITS, type PaperShown, type RowEdit, type RowShown } from "@/lib/domain/assistant/records";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import type { Mend } from "./conversation";
import "./paperRows.css";

const PaperDialog = dynamic(() => import("./PaperDialog"), { ssr: false });

// The rows of a paper before they are recorded (#1372): each as the paper has it, the doubtful ones marked with why, and
// each put right in its place. The review of the page runs again after every change.

const NAMED = { production: "Production", attendance: "Attendance", extra: "On no plan" } as const;
const isNumber = (v: string) => /^\d+(\.\d+)?$/.test(v);

/** A row in one line: how many of what, then where, then the order by its model. */
function said({ kind, cells: c, looks, when }: RowShown): { much: string; what: string; where: string; note: string } {
  const much = kind === "attendance" ? c.present : c.qty, at = when && `${formatDayShort(when.day)} ${when.shift}`;
  return {
    much: isNumber(much) ? formatFigure(Number(much)) : much,
    what: kind === "attendance" ? c.dept : kind === "extra" ? c.item : [c.part, c.parts_no && `# ${c.parts_no}`].filter(Boolean).join(" "),
    where: [at, ...(kind === "attendance" ? EDITS.attendance.filter(({ key, number }) => number && key !== "present" && Number(c[key])).map(({ key, label }) => `${label} ${c[key]}`) : [c.kind, c.line, c.stage, c.machine, c.bom || c.fg, c.mo, c.bom && c.fg])].filter(Boolean).join(", "),
    note: looks.includes(c.note) ? "" : c.note,
  };
}

type OnMend = (e: RowEdit | null, yes?: boolean) => Promise<Mend>;

/** The card of a paper: its rows, then what moves on the orders, then the press that records them. */
export function PaperCard({ card, paper, onCard, onMend }: { card: CardShown; paper: PaperShown; onCard: (card: CardShown, save: boolean) => void; onMend: (card: CardShown, edit: RowEdit | null, yes?: boolean) => Promise<Mend> }) {
  const [at, setAt] = useState<string | null>(null), [told, setTold] = useState(false);
  const mend: OnMend = (e, yes) => onMend(card, e, yes), open = card.state === "waiting", again = card.state === "old" || card.state === "failed";
  return (
    <div>
      <div className={again ? "new-card-over" : undefined}><Proposal title={card.title} changes={card.changes} state={card.state} applyLabel={card.save} onDiscard={() => onCard(card, false)}
        // what is typed in an open row is not on the card yet, and would be lost with the press
        onApply={() => { if (at) setTold(true); else onCard(card, true); }}
        result={(told && at ? "A row is open. Check it again or leave it, then record them." : card.error) || undefined}>
        <PaperRows paper={paper} at={open ? at : null} open={open} onOpen={(k) => { setAt(k); setTold(false); }} onMend={mend} />
      </Proposal></div>
      {again && <Again onMend={mend} />}
    </div>
  );
}

/** Rows that could not be recorded are looked at again, with what was put right on them. */
function Again({ onMend }: { onMend: OnMend }) {
  const { busy, why, put } = useMend(onMend);
  return <div className="new-paper-again"><Why why={why} busy={busy} onYes={() => void put(null, true)} /><Button busy={busy} onClick={() => void put(null)}>Check the rows again</Button></div>;
}

function useMend(onMend: OnMend, onDone?: () => void) {
  const [why, setWhy] = useState<Mend>(null), [busy, setBusy] = useState(false);
  const put = async (e: RowEdit | null, yes = false) => {
    setBusy(true); setWhy(null);
    const r = await onMend(e, yes);
    setBusy(false); setWhy(r); if (!r) onDone?.();
  };
  return { why, busy, put };
}

/** Why the rows were not taken; what the review asks, with the person's yes. */
function Why({ why, busy, onYes }: { why: Mend; busy: boolean; onYes: () => void }) {
  if (!why) return null;
  if ("error" in why) return <p role="alert" className="new-paper-look">{why.error}</p>;
  return <div role="alert" className="new-paper-asks"><p>{why.asks}.</p><Button disabled={busy} onClick={onYes}>Record them anyway</Button></div>;
}

function PaperRows({ paper, at, open, onOpen, onMend }: { paper: PaperShown; at: string | null; open: boolean; onOpen: (key: string | null) => void; onMend: OnMend }) {
  const looks = paper.rows.filter((r) => r.looks.length).length, [seen, setSeen] = useState(false);
  return (
    <div className="new-paper-rows">
      <p>{formatDayShort(paper.day)}, {paper.shift}. {paper.rows.length === 1 ? "One row" : `${formatFigure(paper.rows.length)} rows`}{looks ? <>, <b>{formatFigure(looks)} to look at</b></> : ""}.</p>
      {paper.photo && <Button onClick={() => setSeen(true)}>Open the paper</Button>}
      {seen && paper.photo && <PaperDialog paper={{ href: paper.photo, name: paper.photo.split("/").at(-1)!, title: "The paper", note: `${formatDayShort(paper.day)}, ${paper.shift}`, turn: 0 }} onClose={() => setSeen(false)} />}
      <ul>
        {paper.rows.map((r, i) => {
          const key = `${r.kind} ${r.at}`, s = said(r), first = paper.rows[i - 1]?.kind !== r.kind;
          return (
            <li key={key} data-look={r.looks.length ? "" : undefined}>
              {first && r.kind !== "production" && <strong>{NAMED[r.kind]}</strong>}
              {at === key ? <RowForm row={r} onMend={onMend} onClose={() => onOpen(null)} /> : (
                <div className="new-paper-row">
                  <b>{s.much}</b>
                  <span><span dir="auto">{s.what}</span><small className="hd-muted" dir="auto">{s.where}</small>{s.note && <small className="hd-muted" dir="auto">{s.note}</small>}{r.looks.map((w) => <small key={w} className="new-paper-look" dir="auto">{w}</small>)}</span>
                  {open && !at && <Button variant="quiet" aria-label={`Change row ${i + 1}, ${s.what}`} onClick={() => onOpen(key)}>Change</Button>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function RowForm({ row, onMend, onClose }: { row: RowShown; onMend: OnMend; onClose: () => void }) {
  const [cells, setCells] = useState(row.cells), [out, setOut] = useState(false);
  // put right, the card comes anew and this form is gone with the old one
  const { why, busy, put } = useMend(onMend, onClose), edit = (next: Record<string, string> | null): RowEdit => ({ kind: row.kind, at: row.at, cells: next });
  return (
    <form className="new-paper-form" onSubmit={(e) => { e.preventDefault(); setOut(false); void put(edit(cells)); }}>
      {EDITS[row.kind].map(({ key, label, number, options }) => {
        const set = (v: string) => setCells({ ...cells, [key]: v });
        return (
          <Field key={key} label={label}>
            {number ? <NumberInput value={cells[key] ? Number(cells[key]) : null} onChange={(v) => set(v === null ? "" : String(v))} />
              : options ? <Select value={cells[key]} options={options.map((o) => ({ value: o, label: o }))} onChange={(e) => set(e.target.value)} />
                : <TextInput value={cells[key]} onChange={(e) => set(e.target.value)} dir="auto" />}
          </Field>
        );
      })}
      <Why why={why} busy={busy} onYes={() => void put(edit(out ? null : cells), true)} />
      <div className="hd-row"><Button type="submit" variant="main" busy={busy}>Check it again</Button><Button disabled={busy} onClick={onClose}>Leave it</Button><Button variant="quiet" disabled={busy} onClick={() => { setOut(true); void put(edit(null)); }}>Take the row out</Button></div>
    </form>
  );
}
