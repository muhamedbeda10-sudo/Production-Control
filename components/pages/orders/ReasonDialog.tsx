"use client";

import { useState, useTransition } from "react";
import { Button, Checkbox, Dialog, Field, RadioGroup, TextInput, useToast } from "hadi-ui";
import { saveDelayReasonsAction } from "@/app/orders/actions";
import { DELAY_REASONS, RECOVERY_MAX, type DelayReason } from "@/lib/domain/delayNotes";
import type { CallRow } from "@/lib/domain/orderCalls";

const orders = (n: number) => `${n} ${n === 1 ? "order" : "orders"}`;

/** One reason for a group's late orders: one that has a reason already is left out until it is ticked, and any other can be taken out; kept for all of them or for none
 *  (`saveDelayReasons`), the older notes stay. */
export function ReasonDialog({ day, title, rows, onClose, onSaved }: { day: string; title: string; rows: readonly CallRow[]; onClose: () => void; onSaved: () => void }) {
  const late = rows.filter((r) => r.moKey), toast = useToast();
  const [out, setOut] = useState<ReadonlySet<string>>(() => (late.every((r) => r.reason) ? new Set() : new Set(late.filter((r) => r.reason).map((r) => r.key)))), [reason, setReason] = useState(""), [plan, setPlan] = useState(""), [error, setError] = useState(""), [saving, start] = useTransition();
  const picked = late.filter((r) => !out.has(r.key));
  const turn = (key: string) => setOut((was) => { const next = new Set(was); if (!next.delete(key)) next.add(key); return next; });
  const save = () => {
    if (!picked.length) { setError("Tick an order first."); return; }
    if (!reason) { setError("Pick the reason first."); return; }
    start(async () => {
      setError("");
      const r = await saveDelayReasonsAction({ day, moKeys: picked.map((x) => x.moKey!), reason: reason as DelayReason, action: plan })
        .catch(() => ({ ok: false as const, error: "Not saved: check your connection, refresh the page and look before saving again." }));
      if (!r.ok) { setError(r.error); return; }
      toast(r.data.saved ? `${orders(r.data.saved)}: ${reason}` : `They said ${reason} already`);
      onSaved();
    });
  };
  return (
    <Dialog open onClose={onClose} dirty={!!plan.trim()} title={late.length === 1 ? `Why is ${late[0].bom || late[0].mo} late?` : "One reason for several orders"}
      actions={<><Button disabled={saving} onClick={onClose}>Cancel</Button><Button variant="main" busy={saving} onClick={save}>{picked.length === 1 ? "Save the reason" : `Save for the ${picked.length}`}</Button></>}>
      <div className="new-reasons">
        {late.length > 1 && <fieldset><legend>{title}: tick the orders it is the reason of</legend>{late.map((r) => <Checkbox key={r.key} checked={!out.has(r.key)} disabled={saving} onChange={() => turn(r.key)} label={r.bom || r.mo} hint={[r.bom && r.mo, r.reason && `Now: ${r.reason}`].filter(Boolean).join(". ") || undefined} />)}</fieldset>}
        <RadioGroup label="Why" value={reason} onChange={(v) => { setReason(v); setError(""); }} options={DELAY_REASONS.map((r) => ({ value: r, label: r }))} />
        <Field label="What will be done, and by when" optional hint="One line"><TextInput dir="auto" maxLength={RECOVERY_MAX} value={plan} disabled={saving} onChange={(e) => setPlan(e.target.value)} /></Field>
        {error && <p role="alert">{error}</p>}
      </div>
    </Dialog>
  );
}
