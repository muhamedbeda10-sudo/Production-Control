"use client";

import { useState } from "react";
import { Button, DateInput, Field, NumberInput, Select, TextInput, useToast } from "hadi-ui";
import { SHIFT_PICKS } from "@/components/logChange";
import { PickField, useFixPicks } from "@/components/pages/records/ChangeForm";
import { SaveTyped } from "@/components/pages/records/TypedRows";
import { useLinksAsk } from "@/components/pages/useLinksAsk";
import type { ProductLine } from "@/lib/domain/lines";
import { blankTyped, type TypedRow } from "@/lib/tracking/logTyping";
import type { NeedRow, NeedStage } from "@/lib/tracking/orderNeeds";
import { paperPartOf, RECORDED_AS } from "@/lib/tracking/panelSays";
import { Card } from "./draw";

/** A red cell pressed: the row that is missing, filled in from the cell. It is a row typed in Records: the same lists,
 *  the same checks, what it changes shown first, and nothing saved before the person's own press (#941). */
export function MendForm({ mo, bom, line, day, row, stage, programs, onClose, onSaved }: { /** Its cutting is written by its programs (ADR 0150): the program is picked, never the component. */ programs?: boolean; mo: string; bom: string; line: ProductLine; day: string; row: NeedRow; stage: NeedStage; onClose: () => void; onSaved: () => void }) {
  const [start] = useState<TypedRow>(() => ({ ...blankTyped(1, day), stage: RECORDED_AS[stage], part: programs ? "" : paperPartOf(line, row), mo, bom }));
  const [r, setR] = useState(start), [saving, setSaving] = useState(false), picks = useFixPicks(true), toast = useToast();
  const fg = r.fg || (picks?.orders.find((o) => o.mo === mo)?.fg ?? ""), put = (part: Partial<TypedRow>) => setR((x) => ({ ...x, ...part }));
  const asks = useLinksAsk((Object.keys(start) as (keyof TypedRow)[]).some((k) => r[k] !== start[k]) && "The row typed here");
  const pick = (field: "stage" | "machine" | "part", label: string) => <Field label={label}><PickField field={field} line={line} picks={picks} value={r[field]} onChange={(v) => put({ [field]: v })}
    fix={{ day: r.date, shift: r.shift, stage: r.stage, machine: r.machine, fg, part: r.part, qty: r.qty, mo, bom }} /></Field>;
  return (
    <Card title={`Record ${programs ? "a program's runs" : row.name.toLowerCase()} on ${mo.replace(/^.*\/MO\//, "")}`} note={programs ? "its cutting counts by its programs" : "filled in from the red cell"}>
      {asks}
      <form className="thing-form" onSubmit={(e) => { e.preventDefault(); if (r.qty && r.shift && r.part) setSaving(true); }}>
        {pick("part", programs ? "Program" : "Part")}{pick("stage", "Station")}{pick("machine", "Machine")}
        <Field label="Day"><DateInput label="Day" value={r.date} onChange={(v) => put({ date: v ?? day })} /></Field>
        <Field label="Shift"><Select placeholder="Day or night" options={SHIFT_PICKS} value={r.shift} onChange={(e) => put({ shift: e.target.value })} /></Field>
        {!programs && <Field label="Parts #" optional><TextInput placeholder="1, 3-5" maxLength={60} value={r.partsNo} onChange={(e) => put({ partsNo: e.target.value })} /></Field>}
        <Field label={programs ? "Times it ran" : "Quantity on the paper"}><NumberInput min={1} value={r.qty} onChange={(v) => put({ qty: v })} /></Field>
        <div data-whole="" className="new-actions"><Button type="submit" variant="main" disabled={!r.qty || !r.shift || !r.part} title={!r.part ? "Pick the program first" : !r.qty || !r.shift ? "Write the shift and the quantity first" : undefined}>See what it changes</Button><Button onClick={onClose}>Cancel</Button><span className="thing-note">Nothing is saved before you press Save.</span></div>
      </form>
      {saving && <SaveTyped rows={[{ ...r, fg }]} into={null} onClose={() => setSaving(false)} onSaved={() => { setSaving(false); toast("Recorded"); onSaved(); }} />}
    </Card>
  );
}
