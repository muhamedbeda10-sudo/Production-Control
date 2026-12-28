"use client";

import { useEffect, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { Button, Field, Fold, NumberInput, Proposal, Select, TextInput } from "hadi-ui";
import type { CardShown } from "@/lib/domain/assistant/changes";
import { EDITS, paperIs, type PaperShown, type RowEdit, type RowShown } from "@/lib/domain/assistant/records";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import type { Mend } from "./conversation";
import "./paperRows.css";

const PaperDialog = dynamic(() => import("./PaperDialog"), { ssr: false });

// The rows of a paper before they are recorded (#1372): each as the paper has it, the doubtful ones marked with why, and
// each put right in its place; what is recorded already stands apart and is left out (#1419). The review runs again after every change.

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
type OnCard = (card: CardShown, save: boolean) => void;
type OnMendCard = (card: CardShown, edit: RowEdit | null, yes?: boolean) => Promise<Mend>;

/** The card of a paper: its new rows, those recorded before, what moves on the orders, then the press that records them. */
export function PaperCard({ card, paper, onCard, onMend, onTyping }: { card: CardShown; paper: PaperShown; onCard: OnCard; onMend: OnMendCard; /** A row of it is open. */ onTyping?: (on: boolean) => void }) {
  const [at, setAt] = useState<string | null>(null), [told, setTold] = useState(false);
  const mend: OnMend = (e, yes) => onMend(card, e, yes), open = card.state === "waiting", over = card.state === "old" || card.state === "failed";
  // nothing new on it: its rows are put back first, then recorded as any other
  const all = useMend(mend), again = open && paperIs(paper) === "again";
  const typing = open && at !== null;
  useEffect(() => { onTyping?.(typing); }, [typing]); // eslint-disable-line react-hooks/exhaustive-deps -- told when a row opens or closes alone
  return (
    <div>
      <div className={over ? "new-card-over" : undefined}><Proposal title={card.title} changes={card.changes} state={all.busy ? "busy" : card.state} applyLabel={again ? "Put the rows back" : card.save} onDiscard={() => onCard(card, false)}
        // what is typed in an open row is not on the card yet, and would be lost with the press
        onApply={() => { if (at) setTold(true); else if (again) void all.put(null, true); else onCard(card, true); }}
        result={(told && at ? "A row is open. Check it again or leave it, then record them." : all.why?.error || card.error) || undefined}>
        <PaperRows paper={paper} at={open ? at : null} open={open} onOpen={(k) => { setAt(k); setTold(false); }} onMend={mend} />
      </Proposal></div>
      {over && <Again onMend={mend} />}
    </div>
  );
}

/** Rows that could not be recorded are looked at again, with what was put right on them. */
function Again({ onMend }: { onMend: OnMend }) {
  const { busy, why, put } = useMend(onMend);
  return <div className="new-paper-again"><Why why={why} /><Button busy={busy} onClick={() => void put(null)}>Check the rows again</Button></div>;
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

const Why = ({ why }: { why: Mend }) => (why ? <p role="alert" className="new-paper-look">{why.error}</p> : null);
const keyOf = (r: RowShown): string => `${r.kind} ${r.at}`;

function PaperRows({ paper, at, open, onOpen, onMend }: { paper: PaperShown; at: string | null; open: boolean; onOpen: (key: string | null) => void; onMend: OnMend }) {
  const [seen, setSeen] = useState(false), fresh = paper.rows.filter((r) => !r.held), held = paper.rows.filter((r) => r.held), looks = fresh.filter((r) => r.looks.length).length;
  return (
    <div className="new-paper-rows">
      <p>{formatDayShort(paper.day)}, {paper.shift}. {rowsWord(fresh.length, held.length > 0)}{looks ? <>, <b>{formatFigure(looks)} to look at</b></> : ""}.</p>
      {paper.photo && <Button onClick={() => setSeen(true)}>Open the paper</Button>}
      {seen && paper.photo && <PaperDialog paper={{ href: paper.photo, name: paper.photo.split("/").at(-1)!, title: "The paper", note: `${formatDayShort(paper.day)}, ${paper.shift}`, turn: 0 }} onClose={() => setSeen(false)} />}
      {fresh.length > 0 && <ul>
        {fresh.map((r, i) => {
          const key = keyOf(r);
          return (
            <li key={key} data-look={r.looks.length ? "" : undefined}>
              {fresh[i - 1]?.kind !== r.kind && r.kind !== "production" && <strong>{NAMED[r.kind]}</strong>}
              {at === key ? <RowForm row={r} onMend={onMend} onClose={() => onOpen(null)} />
                : <RowLine row={r} why={r.looks}>{open && !at && <Button variant="quiet" aria-label={`Change row ${i + 1}, ${said(r).what}`} onClick={() => onOpen(key)}>Change</Button>}</RowLine>}
            </li>
          );
        })}
      </ul>}
      {held.length > 0 && <Fold title={open ? "Recorded already, left out" : "Recorded already"} count={held.length}><ul className="new-paper-held">
        {held.map((r) => <li key={keyOf(r)}><RowLine row={r} why={[r.held!]} calm>{open && !at && <PutBack row={r} onMend={onMend} />}</RowLine></li>)}
      </ul></Fold>}
    </div>
  );
}

const rowsWord = (n: number, some: boolean): string => (n === 0 ? "No new row" : n === 1 ? (some ? "One new row" : "One row") : `${formatFigure(n)} ${some ? "new rows" : "rows"}`);

function RowLine({ row, why, calm, children }: { row: RowShown; why: readonly string[]; calm?: boolean; children?: ReactNode }) {
  const s = said(row);
  return (
    <div className="new-paper-row">
      <b>{s.much}</b>
      <span><span dir="auto">{s.what}</span><small className="hd-muted" dir="auto">{s.where}</small>{s.note && <small className="hd-muted" dir="auto">{s.note}</small>}{why.map((w) => <small key={w} className={calm ? "new-paper-why" : "new-paper-look"} dir="auto">{w}</small>)}</span>
      {children}
    </div>
  );
}

/** The person knows that it is another work than the one recorded. */
function PutBack({ row, onMend }: { row: RowShown; onMend: OnMend }) {
  const { why, busy, put } = useMend(onMend);
  return <><Button variant="quiet" busy={busy} aria-label={`Record it all the same, ${said(row).what}`} onClick={() => void put({ kind: row.kind, at: row.at, cells: null, back: true })}>Record it too</Button><Why why={why} /></>;
}

function RowForm({ row, onMend, onClose }: { row: RowShown; onMend: OnMend; onClose: () => void }) {
  const [cells, setCells] = useState(row.cells);
  // put right, the card comes anew and this form is gone with the old one
  const { why, busy, put } = useMend(onMend, onClose), edit = (next: Record<string, string> | null): RowEdit => ({ kind: row.kind, at: row.at, cells: next });
  return (
    <form className="new-paper-form" onSubmit={(e) => { e.preventDefault(); void put(edit(cells)); }}>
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
      <Why why={why} />
      <div className="hd-row"><Button type="submit" variant="main" busy={busy}>Check it again</Button><Button disabled={busy} onClick={onClose}>Leave it</Button><Button variant="quiet" disabled={busy} onClick={() => void put(edit(null))}>Take the row out</Button></div>
    </form>
  );
}
