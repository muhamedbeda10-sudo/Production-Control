"use client";

import { useState, useTransition, type FormEvent } from "react";
import { CalendarClock } from "lucide-react";
import { Button, DateInput, Field, FormError, Input, Select } from "@/components/primitives";
import { Modal, ModalActions, ModalSection } from "@/components/Modal";
import { saveDelayNoteAction } from "@/app/reports/actions";
import { DELAY_REASONS, RECOVERY_MAX, delayReasonOf, type DelayReason } from "@/lib/domain/delayNotes";
import { formatDate } from "@/lib/domain/format";

/** The MO a note is typed for: its row of the orders source (lib/server/reports/sources.ts). */
export interface NoteRow { moKey: string; mo: string; product: string; fg: string; reason: string; action: string; expected: string | null; expectedTyped: boolean }

/** A delayed MO's note: the reason from the fixed list, one recovery line, the expected date (empty: computed). */
export function DelayNoteModal({ row, day, onClose, onSaved }: { row: NoteRow; day: string; onClose: () => void; onSaved: () => void }) {
  const [reason, setReason] = useState<DelayReason | "">(delayReasonOf(row.reason) ?? "");
  const [action, setAction] = useState(row.action);
  const [expected, setExpected] = useState(row.expectedTyped && row.expected ? row.expected : "");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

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
    <Modal title={`Delay note · ${row.mo || row.moKey}`} sub={`${row.product || row.fg} · ${formatDate(day)}`} icon={CalendarClock} busy={pending} onClose={onClose} width="max-w-lg">
      <form onSubmit={submit}>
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
    </Modal>
  );
}
