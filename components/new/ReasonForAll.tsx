"use client";

import { useState, useTransition } from "react";
import { Button, Select, useToast } from "hadi-next";
import { saveDelayReasonsAction } from "@/app/new/orders/actions";
import { DELAY_REASONS, type DelayReason } from "@/lib/domain/delayNotes";
import { lateOf, type StationRow } from "@/lib/domain/stationList";

const orders = (n: number) => `${n} ${n === 1 ? "order" : "orders"}`;

/** Why the ticked late orders are late: one reason of the fixed list for all of them, kept for all or for none. An order
 *  ticked on several lines is one; one that is not late takes no reason and is said. */
export function ReasonForAll({ day, rows, done }: { day: string; rows: readonly Pick<StationRow, "mo" | "late">[]; done: () => void }) {
  const { late, others } = lateOf(rows), toast = useToast();
  const [reason, setReason] = useState<DelayReason | "">(""), [error, setError] = useState(""), [saving, start] = useTransition();
  if (!late.length) return <span>None of these is late: only a late order takes a reason.</span>;
  const save = () => {
    if (!reason) { setError("Pick the reason first."); return; }
    start(async () => {
      setError("");
      const r = await saveDelayReasonsAction({ day, moKeys: late, reason })
        .catch(() => ({ ok: false as const, error: "Not saved: check your connection, refresh the page and look before saving again." }));
      if (!r.ok) { setError(r.error); return; }
      toast(r.data.saved ? `${orders(r.data.saved)}: ${reason}` : `They said ${reason} already`);
      done();
    });
  };
  return (
    <>
      <Select aria-label="Why they are late" placeholder="Why late?" options={DELAY_REASONS.map((r) => ({ value: r, label: r }))} value={reason} disabled={saving} onChange={(e) => { setReason(e.target.value as DelayReason | ""); setError(""); }} />
      <Button variant="main" busy={saving} onClick={save}>Save for {orders(late.length)}</Button>
      {others > 0 && <span className="hd-muted">{orders(others)} not late, left out</span>}
      {error && <span role="alert">{error}</span>}
    </>
  );
}
