"use client";

import { useState, useTransition } from "react";
import { Button, DateInput, Field, Select, TextInput, useToast } from "hadi-ui";
import { useLinksAsk } from "@/components/pages/useLinksAsk";
import { saveDelayNoteAction } from "@/app/reports/actions";
import { DELAY_REASONS, RECOVERY_MAX, delayReasonOf, type DelayReason } from "@/lib/domain/delayNotes";
import { formatDate } from "@/lib/domain/format";
import type { NoteRow } from "@/lib/tracking/delays";

export type NoteOf = Pick<NoteRow, "mo" | "moKey" | "reason" | "action" | "expected" | "expectedTyped">;

/** One late order's note: the reason of the fixed list, how it recovers in one line, and the day it is expected (empty:
 *  the day the app works out). Kept with the person's name; the older notes stay. What is typed is asked about before a link or `useLeave` leads away. */
export function LateNote({ day, of, done }: { day: string; of: NoteOf; done: () => void }) {
  const [reason, setReason] = useState<DelayReason | "">(delayReasonOf(of.reason) ?? ""), [plan, setPlan] = useState(of.action);
  const [expected, setExpected] = useState(of.expectedTyped ? of.expected || null : null), [error, setError] = useState(""), [saving, start] = useTransition(), toast = useToast();
  const was = { reason: delayReasonOf(of.reason) ?? "", expected: of.expectedTyped ? of.expected || null : null };
  const asks = useLinksAsk((reason !== was.reason || plan !== of.action || expected !== was.expected) && "The reason typed here");
  const save = () => {
    if (!reason) { setError("Pick the reason first."); return; }
    start(async () => {
      setError("");
      const r = await saveDelayNoteAction({ day, moKey: of.moKey, reason, action: plan, expected: expected ?? "" })
        .catch(() => ({ ok: false as const, error: "Not saved: check your connection, refresh the page and look before saving again." }));
      if (!r.ok) { setError(r.error); return; }
      toast(`${of.mo || of.moKey}: ${reason}`);
      done();
    });
  };
  const computed = of.expected && !of.expectedTyped ? ` (${formatDate(of.expected)})` : "";
  return (
    <form className="new-reason" onSubmit={(e) => { e.preventDefault(); save(); }}>
      {asks}
      <Field label="Why it is late" error={error || undefined}><Select placeholder="Pick the reason" options={DELAY_REASONS.map((r) => ({ value: r, label: r }))} value={reason} disabled={saving} onChange={(e) => { setReason(e.target.value as DelayReason | ""); setError(""); }} /></Field>
      <Field label="How it recovers" optional hint="One line"><TextInput dir="auto" maxLength={RECOVERY_MAX} value={plan} disabled={saving} onChange={(e) => setPlan(e.target.value)} /></Field>
      <Field label="Expected day" optional hint={`Left empty, the day the app works out${computed}`}><DateInput label="Expected day" min={day} value={expected} onChange={setExpected} /></Field>
      <div><Button type="submit" variant="main" busy={saving}>Save the note</Button></div>
    </form>
  );
}
