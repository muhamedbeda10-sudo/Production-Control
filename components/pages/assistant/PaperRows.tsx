"use client";

import { useState } from "react";
import { Button, Field, NumberInput, TextInput } from "hadi-ui";
import { EDITS, type PaperShown, type RowEdit, type RowShown } from "@/lib/domain/assistant/records";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import "./paperRows.css";

// The rows of a paper before they are recorded (#1372): each as the paper has it, the doubtful ones marked with why, and
// each put right in its place. The review of the page runs again after every change.

const NAMED = { production: "Production", attendance: "Attendance", extra: "On no plan" } as const;
const isNumber = (v: string) => /^\d+(\.\d+)?$/.test(v);

/** A row in one line: how many of what, then where, then the order by its model. */
function said({ kind, cells: c }: RowShown): { much: string; what: string; where: string } {
  const much = kind === "attendance" ? c.present : c.qty;
  return {
    much: isNumber(much) ? formatFigure(Number(much)) : much,
    what: kind === "attendance" ? c.dept : kind === "extra" ? c.item : [c.part, c.parts_no && `# ${c.parts_no}`].filter(Boolean).join(" "),
    where: kind === "attendance" ? EDITS.attendance.slice(1, 5).filter(({ key }) => Number(c[key])).map(({ key, label }) => `${label} ${c[key]}`).join(", ") : [c.stage, c.machine, c.bom, c.mo].filter(Boolean).join(", "),
  };
}

export function PaperRows({ paper, open, onMend }: { paper: PaperShown; /** False once it is being saved. */ open: boolean; onMend: (e: RowEdit) => Promise<string | null> }) {
  const [at, setAt] = useState<string | null>(null), looks = paper.rows.filter((r) => r.looks.length).length;
  return (
    <div className="new-paper-rows">
      <p>{formatDayShort(paper.day)}, {paper.shift}. {formatFigure(paper.rows.length)} rows{looks ? <>, <b>{formatFigure(looks)} to look at</b></> : ""}.{paper.photo && <> <a href={paper.photo} target="_blank" rel="noreferrer">Open the paper</a></>}</p>
      <ul>
        {paper.rows.map((r, i) => {
          const key = `${r.kind} ${r.at}`, s = said(r), first = paper.rows[i - 1]?.kind !== r.kind;
          return (
            <li key={key} data-look={r.looks.length ? "" : undefined}>
              {first && r.kind !== "production" && <strong>{NAMED[r.kind]}</strong>}
              {at === key && open ? <RowForm row={r} onMend={onMend} onClose={() => setAt(null)} /> : (
                <div className="new-paper-row">
                  <b>{s.much}</b>
                  <span><span dir="auto">{s.what}</span><small className="hd-muted" dir="auto">{s.where}</small>{r.looks.map((w) => <small key={w} className="new-paper-look" dir="auto">{w}</small>)}</span>
                  {open && <Button variant="quiet" aria-label={`Change row ${i + 1}, ${s.what}`} onClick={() => setAt(key)}>Change</Button>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function RowForm({ row, onMend, onClose }: { row: RowShown; onMend: (e: RowEdit) => Promise<string | null>; onClose: () => void }) {
  const [cells, setCells] = useState(row.cells), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const put = async (next: Record<string, string> | null) => {
    setBusy(true); setError(null);
    const why = await onMend({ kind: row.kind, at: row.at, cells: next });
    // put right, the card comes anew and this form is gone with the old one
    setBusy(false); setError(why); if (!why) onClose();
  };
  return (
    <form className="new-paper-form" onSubmit={(e) => { e.preventDefault(); void put(cells); }}>
      {EDITS[row.kind].map(({ key, label, number }) => (
        <Field key={key} label={label}>
          {number ? <NumberInput value={cells[key] ? Number(cells[key]) : null} onChange={(v) => setCells({ ...cells, [key]: v === null ? "" : String(v) })} />
            : <TextInput value={cells[key]} onChange={(e) => setCells({ ...cells, [key]: e.target.value })} dir="auto" />}
        </Field>
      ))}
      {error && <p role="alert" className="new-paper-look">{error}</p>}
      <div className="hd-row"><Button type="submit" variant="main" busy={busy}>Check it again</Button><Button disabled={busy} onClick={onClose}>Leave it</Button><Button variant="quiet" disabled={busy} onClick={() => void put(null)}>Take the row out</Button></div>
    </form>
  );
}
