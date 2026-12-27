"use client";

import { useEffect, useRef, useState, useTransition, type KeyboardEvent } from "react";
import { Plus, X } from "lucide-react";
import { Button, Checkbox, Dialog, Field, IconButton, Loading, Notice, NumberInput, Select, TextInput } from "hadi-ui";
import { MovedOrders } from "@/components/pages/MovedOrders";
import { reviewTyped, saveTyped } from "@/app/records/actions";
import { FIELD_NAME, SHIFT_PICKS } from "@/components/logChange";
import { componentName } from "@/lib/domain/componentName";
import { formatFigure } from "@/lib/domain/format";
import type { ProductLine } from "@/lib/domain/lines";
import { blankTyped, typedEmpty, type TypedField, type TypedRow } from "@/lib/tracking/logTyping";
import type { FixField, FixPicks, LogFix } from "@/lib/tracking/recordingLog";
import { PickField, useFixPicks } from "./ChangeForm";

// Production rows typed as in Excel (#941, Beda 16-12) under the recorded rows: Enter in a row's quantity adds the next
// one with its shift, stage and machine; a copy or a paste adds its own. Then what they move is shown, and Save records
// them as one recording, or on the photo open beside them. The checks are the server's (reviewTypedRows).

/** A typed row's line: its order's, else its FG's or BoM's, else the line on screen, else the transformers. */
function lineOf(r: TypedRow, picks: FixPicks | null, line: ProductLine | ""): ProductLine {
  const o = picks?.orders.find((x) => (r.mo ? x.mo === r.mo : (!!r.bom && x.bom === r.bom) || (!!r.fg && x.fg === r.fg)));
  return o?.line ?? (line || "TR");
}
const asFix = (r: TypedRow): LogFix => ({ day: r.date, shift: r.shift, stage: r.stage, machine: r.machine, fg: r.fg, part: r.part, qty: r.qty, mo: r.mo, bom: r.bom });
const HEADS = ["Shift", "Stage", "Machine", "BoM or FG", "Part", "Parts #", "Quantity", "Order", ""];

export function TypedRows({ rows, set, line, day, into, onSaved }: { rows: TypedRow[]; set: (rows: TypedRow[]) => void; line: ProductLine | ""; day: string; /** the photo they join */ into: number | null; onSaved: () => void }) {
  const picks = useFixPicks(true), [saving, setSaving] = useState(false), box = useRef<HTMLElement>(null);
  const put = (key: number, part: Partial<TypedRow>) => set(rows.map((r) => (r.key === key ? { ...r, ...part } : r)));
  const pick = (r: TypedRow, field: FixField) => <Field hideLabel label={FIELD_NAME[field]}><PickField field={field} fix={asFix(r)} line={lineOf(r, picks, line)} picks={picks} value={r[field]} onChange={(v) => {
    const o = field === "mo" ? picks?.orders.find((x) => x.mo === v) : undefined;
    put(r.key, { [field as TypedField]: v, ...(o ? { fg: o.fg || r.fg, bom: o.bom || r.bom } : {}) });
  }} /></Field>;
  const next = () => { const key = Math.max(0, ...rows.map((r) => r.key)) + 1; set([...rows, blankTyped(key, day, rows.at(-1))]); };
  // the row just added takes the typing
  const count = rows.length, was = useRef(0);
  useEffect(() => {
    if (count > was.current) box.current?.querySelector<HTMLElement>("tbody tr:last-child select")?.focus();
    was.current = count;
  }, [count]);
  const keys = (r: TypedRow) => (e: KeyboardEvent) => {
    if (e.key !== "Enter" || e.defaultPrevented) return;
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); setSaving(true); }
    else if ((e.target as HTMLElement).getAttribute("aria-label") === "Quantity" && rows.at(-1)?.key === r.key) { e.preventDefault(); next(); }
  };
  return (
    <section className="new-typed" ref={box} aria-label="Rows being typed">
      <header><b>{formatFigure(rows.length)} {rows.length === 1 ? "row" : "rows"} being typed, not saved</b><span className="hd-muted">{into === null ? "Paste rows from Excel to add them." : "They join the photo open beside."} Enter in the quantity adds the next row.</span></header>
      <div className="new-scroll">
        <table>
          <thead><tr>{HEADS.map((h) => <th key={h} scope="col">{h || <span className="hd-sr">Remove</span>}</th>)}</tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.key} onKeyDown={keys(r)}>
              <td><Select aria-label="Shift" placeholder="Shift" options={SHIFT_PICKS} value={r.shift} onChange={(e) => put(r.key, { shift: e.target.value })} /></td>
              <td>{pick(r, "stage")}</td><td>{pick(r, "machine")}</td><td>{pick(r, r.fg && !r.bom ? "fg" : "bom")}</td><td>{pick(r, "part")}</td>
              <td><TextInput aria-label="Parts #" placeholder="1, 3-5" maxLength={60} value={r.partsNo} onChange={(e) => put(r.key, { partsNo: e.target.value })} /></td>
              <td><NumberInput aria-label="Quantity" min={1} value={r.qty} onChange={(v) => put(r.key, { qty: v })} /></td>
              <td>{pick(r, "mo")}</td>
              <td><IconButton label="Remove this typed row" icon={<X size={16} aria-hidden />} onClick={() => set(rows.filter((x) => x.key !== r.key))} /></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <div className="new-actions"><Button icon={<Plus size={16} aria-hidden />} onClick={next}>Another row</Button><Button onClick={() => set([])}>Drop them</Button><Button variant="main" onClick={() => setSaving(true)}>See what they change</Button></div>
      {saving && <SaveTyped rows={rows} into={into} onClose={() => setSaving(false)} onSaved={() => { setSaving(false); onSaved(); }} />}
    </section>
  );
}

type Reviewed = Extract<Awaited<ReturnType<typeof reviewTyped>>, { ok: true }>["data"];
/** What typed rows change, and their save: under the recorded rows, and in the side panel (ADR 0145). */
export function SaveTyped({ rows, into, onClose, onSaved }: { rows: TypedRow[]; into: number | null; onClose: () => void; onSaved: () => void }) {
  const [send] = useState(() => rows.filter((r) => !typedEmpty(r)).map(({ date, shift, stage, machine, fg, bom, part, partsNo, qty, mo }) => ({ date, shift, stage, machine, fg, bom, part, partsNo, qty, mo })));
  const [review, setReview] = useState<Reviewed | null>(null), [anyway, setAnyway] = useState<ReadonlySet<number>>(new Set()), [error, setError] = useState(""), [pending, start] = useTransition();
  const doReview = () => start(async () => {
    setError("");
    const r = await reviewTyped({ rows: send }).catch(() => ({ ok: false as const, error: "What they change could not be worked out: try again." }));
    if (r.ok) { setReview(r.data); setAnyway(new Set()); } else setError(r.error);
  });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when it opens
  useEffect(() => { if (send.length) doReview(); }, []);
  const undecided = review?.flags.filter((f, i) => f && !anyway.has(i)).length ?? 0;
  const save = () => review && !undecided && start(async () => {
    setError("");
    const r = await saveTyped({ rows: send, at: review.at, anyway: [...anyway], into }).catch(() => ({ ok: false as const, code: undefined, error: "Not saved: check your connection and try again." }));
    if (r.ok) { onSaved(); return; }
    setError(r.error);
    if (r.code === "stale") doReview();
  });
  return (
    <Dialog open wide title={`Record ${formatFigure(send.length)} typed ${send.length === 1 ? "row" : "rows"}`} onClose={() => { if (!pending) onClose(); }}
      actions={<><Button disabled={pending} onClick={onClose}>Back to typing</Button>{review ? <Button variant="main" busy={pending} disabled={undecided > 0} title={undecided ? "Tick each row named above, or go back" : undefined} onClick={save}>Save</Button> : <Button variant="main" busy={pending} disabled={!send.length} onClick={doReview}>Try again</Button>}</>}>
      {!send.length && <p>Every typed row is empty.</p>}
      {pending && !review && <Loading />}
      {review && <ul className="new-moved">{send.map((r, i) => (
        <li key={i}><b>{formatFigure(r.qty ?? 0)} {componentName(r.part) || "units"}, {[r.stage, r.machine, r.shift, r.mo || r.bom || r.fg, r.partsNo && `Parts # ${r.partsNo}`].filter(Boolean).join(", ")}</b>
          {review.notes[i]?.length > 0 && <span className="hd-muted">{review.notes[i].join(". ")}</span>}
          {review.flags[i] && <Checkbox label={`${review.flags[i]!.why}. Record it all the same`} checked={anyway.has(i)} onChange={(e) => { const on = e.target.checked; setAnyway((s) => { const n = new Set(s); if (on) n.add(i); else n.delete(i); return n; }); }} />}</li>
      ))}</ul>}
      {review && <Notice tone="info"><b>What they change</b><MovedOrders moved={review.moved} /></Notice>}
      {error && <Notice tone="danger">{error}</Notice>}
    </Dialog>
  );
}
