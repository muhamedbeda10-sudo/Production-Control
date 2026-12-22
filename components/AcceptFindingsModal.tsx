"use client";

import { useState, useTransition, type FormEvent } from "react";
import { CheckCheck, Undo2 } from "lucide-react";
import { Button, Field, FormError, Input } from "@/components/primitives";
import { Modal, ModalActions, ModalSection } from "@/components/Modal";
import { acceptQuality, putBackQuality } from "@/app/log/actions";
import { formatFigure } from "@/lib/domain/format";
import type { DqIssue } from "@/lib/tracking/dataQuality";

/** Data quality findings accepted as they are, with one short reason, or put back on the list (#1254). */
export function AcceptFindingsModal({ issues, back, onClose, onSaved }: { issues: readonly DqIssue[]; back: boolean; onClose: () => void; onSaved: () => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const marks = [...new Set(issues.map((i) => i.mark))], n = `${formatFigure(issues.length)} finding${issues.length === 1 ? "" : "s"}`;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    start(async () => {
      setError("");
      const r = await (back ? putBackQuality({ marks }) : acceptQuality({ marks, reason }))
        .catch(() => ({ ok: false as const, error: "Not saved: check your connection and refresh the page." }));
      if (r.ok) onSaved(); else setError(r.error);
    });
  };
  return (
    <Modal title={back ? `Put back ${n}` : `Accept ${n}`} sub={issues[0]?.alike} icon={back ? Undo2 : CheckCheck} busy={pending} onClose={onClose} width="max-w-lg">
      <form onSubmit={submit}>
        <ModalSection title={back ? "Back on the list, to be corrected" : "Off the list as they are"} hint={back ? undefined : "The records stay as they are; more of the same found later brings them back. Kept in Change history with your name."}>
          {!back && <Field label="Why they stay" layout="stack"><Input value={reason} maxLength={300} required dir="auto" onChange={(e) => setReason(e.target.value)} placeholder="e.g. Before the app, no paper to correct from" /></Field>}
        </ModalSection>
        <FormError error={error} />
        <ModalActions>
          <Button variant="ghost" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button type="submit" variant="primary" busy={pending}>{back ? "Put back" : "Accept"}</Button>
        </ModalActions>
      </form>
    </Modal>
  );
}
