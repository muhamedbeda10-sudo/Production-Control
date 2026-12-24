"use client";

import { useId, useState } from "react";
import { Button, DateInput, Dialog, Field, Notice, NumberInput, Select, Textarea, TextInput } from "hadi-next";
import { addCloseoutNote, setCloseoutStatus, updateCloseoutEntry, updateCloseoutGroup, updateCloseoutNote } from "@/app/handover/actions";
import { useUnsaved } from "@/components/useUnsaved";
import { CLOSEOUT_CANCELLED_STATUS, CLOSEOUT_PRODUCTS, CLOSEOUT_STATUSES, cancelLocked, isCancelledStatus, reasonNotes } from "@/lib/domain/closeout";
import { resolveLine, type ProductLine } from "@/lib/domain/lines";
import { LV_PANELS } from "@/lib/domain/rules/routing";
import { daysOf, erpNumber, lineWords, notErp, type LogLine, type Send } from "./LogView";

/** The components of a line, as its closings name them; another name may be typed. */
const PRODUCTS_OF: Record<ProductLine, readonly string[]> = { TR: CLOSEOUT_PRODUCTS, LV: LV_PANELS, MB: ["DMB", "SMB"] };
const picks = (words: readonly string[], now: string) => [...new Set([...(now ? [now] : []), ...words])].map((w) => ({ value: w, label: w }));

/** A row of the closing log edited, or what the rows of one line share (each keeps its own day and pieces). */
export function EditForm({ line: l, knownSois, send, onClose }: { line: LogLine; knownSois: string[]; send: Send; onClose: () => void }) {
  const e = l.head, many = l.rows.length > 1;
  const [first] = useState({ date: e.dateISO, soi: e.soi ?? "", product: e.product, fgCode: e.fgCode, closeoutMo: e.closeoutMo, qty: e.qty as number | null, status: e.status });
  const [form, setForm] = useState(first), [error, setError] = useState(""), [busy, setBusy] = useState(false), dirty = JSON.stringify(form) !== JSON.stringify(first);
  const id = useId(), sois = `${id}s`, parts = `${id}p`;
  useUnsaved(dirty && "The changes typed here");
  const set = (part: Partial<typeof form>) => setForm((f) => ({ ...f, ...part }));
  const locked = cancelLocked(e.status, reasonNotes(l.notes).length);
  // a number it had already stands as it is; a new one has the ERP's shape
  const noErp = form.closeoutMo !== first.closeoutMo || !form.closeoutMo.trim() ? notErp(form.closeoutMo) : null;
  const need = !form.product.trim() ? "its component" : noErp ? "its ERP number" : !many && (form.qty === null || !form.date) ? "its day and pieces" : "";
  const save = async () => {
    setBusy(true); setError("");
    const shared = { soi: form.soi, product: form.product, closeoutMo: form.closeoutMo === first.closeoutMo ? form.closeoutMo : erpNumber(form.closeoutMo), status: form.status };
    const wrong = many
      ? await send(updateCloseoutGroup, { ids: l.rows.map((r) => r.id).join(","), versions: l.rows.map((r) => r.version).join(","), ...shared }, `${l.rows.length} rows saved.`, onClose)
      : await send(updateCloseoutEntry, { id: String(e.id), version: e.version, date: form.date, fgCode: form.fgCode, qty: String(form.qty ?? ""), ...shared }, "Saved.", onClose);
    setBusy(false);
    if (wrong) setError(wrong);
  };
  return (
    <Dialog open wide title={many ? `Edit the ${l.rows.length} rows of ${lineWords(l)}` : `Edit ${lineWords(l)}`} dirty={dirty} onClose={() => { if (!busy) onClose(); }}
      actions={<><Button disabled={busy} onClick={onClose}>Cancel</Button><Button variant="main" busy={busy} disabled={!!need} title={need ? `Give ${need}` : undefined} onClick={() => void save()}>Save</Button></>}>
      <div className="new-change">
        {many && <p className="hd-muted">What its rows share. Each keeps its own day and pieces.</p>}
        <datalist id={sois}>{knownSois.map((s) => <option key={s} value={s} />)}</datalist><datalist id={parts}>{PRODUCTS_OF[resolveLine(e.line)].map((s) => <option key={s} value={s} />)}</datalist>
        <div className="new-fix">
          {!many && <Field label="Day"><DateInput label="Day" value={form.date} onChange={(v) => set({ date: v ?? "" })} /></Field>}
          <Field label="SOI" optional><TextInput list={sois} value={form.soi} onChange={(ev) => set({ soi: ev.target.value })} /></Field>
          <Field label="Component"><TextInput list={parts} value={form.product} onChange={(ev) => set({ product: ev.target.value })} /></Field>
          {!many && <Field label="FG code" optional hint={e.fgGuessed ? "Made up from the component and its BoM: check it. Saving the row confirms it." : undefined}><TextInput value={form.fgCode} onChange={(ev) => set({ fgCode: ev.target.value })} /></Field>}
          <Field label="ERP number" error={form.closeoutMo.trim() ? noErp ?? undefined : undefined} hint={form.closeoutMo.trim() ? undefined : "The row is saved with its number. To change nothing but the state, use the row's own buttons."}><TextInput placeholder="SF01/MO/…" value={form.closeoutMo} onChange={(ev) => set({ closeoutMo: ev.target.value })} /></Field>
          {!many && <Field label="Pieces"><NumberInput min={0} step={1} value={form.qty} onChange={(v) => set({ qty: v })} /></Field>}
          <Field label="State" hint={locked ? "To cancel it, use Cancel it: it asks for the reason." : undefined}><Select value={form.status} onChange={(ev) => set({ status: ev.target.value })} options={picks(CLOSEOUT_STATUSES, e.status).filter((s) => !(locked && isCancelledStatus(s.value)))} /></Field>
        </div>
        {error && <Notice tone="danger">{error}</Notice>}
      </div>
    </Dialog>
  );
}

/** A line cancelled with its reason, kept as a note on it. */
export function CancelForm({ line: l, send, onClose }: { line: LogLine; send: Send; onClose: () => void }) {
  const [why, setWhy] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState(false), said = reasonNotes(l.notes)[0];
  // the reason is kept once: a second try after a refusal does not write it again
  const [kept, setKept] = useState<{ id: string; text: string } | null>(null);
  useUnsaved(!!why.trim() && "The reason typed here");
  const save = async () => {
    setBusy(true); setError("");
    const text = why.trim();
    let wrong: string | null = null;
    if (text && !kept) {
      const fd = new FormData();
      fd.set("id", String(l.head.id)); fd.set("text", text);
      const r = await addCloseoutNote(fd).catch(() => ({ ok: false as const, error: "The answer did not come back: refresh the page to see whether the reason was saved." }));
      if (r.ok) setKept({ id: String(r.data.id), text }); else wrong = r.error;
    } else if (text && kept && kept.text !== text) wrong = await send(updateCloseoutNote, { noteId: kept.id, text }, "Reason saved.", () => setKept({ id: kept.id, text }));
    wrong ??= await send(setCloseoutStatus, { ids: l.rows.map((r) => r.id).join(","), status: CLOSEOUT_CANCELLED_STATUS }, `${lineWords(l)} cancelled.`, onClose);
    setBusy(false);
    if (wrong) setError(wrong);
  };
  return (
    <Dialog open title={`Cancel ${lineWords(l)}?`} dirty={!!why.trim()} onClose={() => { if (!busy) onClose(); }}
      actions={<><Button disabled={busy} onClick={onClose}>Keep it</Button><Button variant="danger" busy={busy} disabled={!why.trim() && !said} title={!why.trim() && !said ? "Write the reason first" : undefined} onClick={() => void save()}>Cancel the {l.rows.length > 1 ? `${l.rows.length} rows` : "row"}</Button></>}>
      <div className="new-change">
        <p>{l.head.product}, {daysOf(l)}. A cancelled row leaves this list and holds nothing; its state brings it back.</p>
        <Field label="Why" optional={!!said} hint={said ? `Its last note stands as the reason: ${said.text}` : undefined}><Textarea dir="auto" rows={3} value={why} onChange={(e) => setWhy(e.target.value)} /></Field>
        {error && <Notice tone="danger">{error}</Notice>}
      </div>
    </Dialog>
  );
}
