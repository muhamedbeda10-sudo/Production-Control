"use client";

import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { Button, DateInput, Field, FormError, Input, Select } from "@/components/primitives";
import { Modal, ModalActions, ModalSection } from "@/components/Modal";
import { SidePanel } from "@/components/SidePanel";
import { saveDelayNoteAction } from "@/app/reports/actions";
import { DELAY_REASONS, RECOVERY_MAX, delayReasonOf, type DelayReason } from "@/lib/domain/delayNotes";
import type { NoteRow } from "@/lib/tracking/delays";
import { formatDate } from "@/lib/domain/format";

export type { NoteRow };

type NoteProps = { row: NoteRow; day: string; onClose: () => void; onSaved: () => void };

/** A delayed MO's note: the reason from the fixed list, one recovery line, the expected date (empty: computed). */
export function DelayNoteModal(p: NoteProps) {
  const [pending, setPending] = useState(false);
  return (
    <Modal title={`Delay note · ${p.row.mo || p.row.moKey}`} sub={`${p.row.product || p.row.fg} · ${formatDate(p.day)}`} busy={pending} onClose={p.onClose} width="max-w-lg">
      <DelayNoteForm {...p} onBusy={setPending} />
    </Modal>
  );
}

/** The same note written beside the list it belongs to (#1270): the rows stay in sight. */
export function DelayNotePanel(p: NoteProps) {
  return (
    <SidePanel title={`Why is ${p.row.mo || p.row.moKey} late?`} sub={[p.row.product || p.row.fg, formatDate(p.day)].filter(Boolean).join(", ")} onClose={p.onClose}>
      <DelayNoteForm key={p.row.moKey} {...p} focus />
    </SidePanel>
  );
}

function DelayNoteForm({ row, day, onClose, onSaved, onBusy, focus = false }: NoteProps & { onBusy?: (busy: boolean) => void; /** The first field takes the keyboard (a dialog does it itself). */ focus?: boolean }) {
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!focus) return;
    const f = requestAnimationFrame(() => form.current?.querySelector("select")?.focus({ preventScroll: true })); // after the panel took it for itself
    return () => cancelAnimationFrame(f);
  }, [focus]);
  const [reason, setReason] = useState<DelayReason | "">(delayReasonOf(row.reason) ?? "");
  const [action, setAction] = useState(row.action);
  const [expected, setExpected] = useState(row.expectedTyped && row.expected ? row.expected : "");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  useEffect(() => { onBusy?.(pending); }, [onBusy, pending]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!reason) { setError("Pick the delay reason."); return; }
    start(async () => {
      setError("");
      const r = await saveDelayNoteAction({ day, moKey: row.moKey, reason, action, expected })
        .catch(() => ({ ok: false as const, error: "Not saved: check your connection, refresh and check the note before saving again." }));
      if (r.ok) onSaved(); else setError(r.error);
    });
  };

  return (
      <form ref={form} onSubmit={submit}>
        <ModalSection title="Why it is late, and how it recovers" hint="Kept in Change history with your name. It shows on this day's report and the days after, until a newer note.">
          <div className="space-y-3">
            <Field label="Delay reason" layout="stack">
              <Select value={reason} required onChange={(e) => setReason(e.target.value as DelayReason | "")}>
                <option value="">Pick the reason…</option>
                {DELAY_REASONS.map((x) => <option key={x} value={x}>{x}</option>)}
              </Select>
            </Field>
            <Field label="Recovery plan" hint={`One line, up to ${RECOVERY_MAX} characters`} layout="stack">
              <Input value={action} maxLength={RECOVERY_MAX} dir="auto" onChange={(e) => setAction(e.target.value)} placeholder="e.g. Second shift on welding until Thursday" />
            </Field>
            <Field label="Expected completion" hint={row.expected && !row.expectedTyped ? `Empty: the computed date (${formatDate(row.expected)})` : "Empty: the computed date"} layout="stack">
              <DateInput value={expected} min={day} onChange={(e) => setExpected(e.target.value)} />
            </Field>
          </div>
        </ModalSection>
        <FormError error={error} />
        <ModalActions>
          <Button variant="ghost" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button type="submit" variant="primary" busy={pending}>Save note</Button>
        </ModalActions>
      </form>
  );
}
