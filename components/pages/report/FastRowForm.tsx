"use client";

import { useState, useTransition } from "react";
import { Button, Field, TextInput, useToast } from "hadi-ui";
import { useLinksAsk } from "@/components/pages/useLinksAsk";
import { saveFastActionAction } from "@/app/reports/actions";
import { cleanCell, FAST_FIELD_IDS, FAST_FIELDS, FAST_MAX, isFigure, type FastCells, type FastField } from "@/lib/domain/fastAction";

/** A row of the report's table: its cells by the source's names, and what each holds with nothing typed on the day. */
export type SheetRow = { row: string; work: string; centreName: string; own: string } & { [f in FastField]: string | null };

/** One row of the Fast Action Meeting sheet, typed over (#1443). A cell that is put back to the app's own follows it again. */
export function FastRowForm({ day, row, done }: { day: string; row: SheetRow; done: () => void }) {
  const was = Object.fromEntries(FAST_FIELD_IDS.map((f) => [f, row[f] ?? ""])) as FastCells, own = JSON.parse(row.own) as FastCells;
  const [cells, setCells] = useState(was), [errors, setErrors] = useState<Partial<FastCells>>({}), [error, setError] = useState(""), [saving, start] = useTransition(), toast = useToast();
  const moved = FAST_FIELD_IDS.filter((f) => cells[f] !== was[f]), asks = useLinksAsk(moved.length > 0 && "What is typed here");
  const save = () => {
    const bad = Object.fromEntries(moved.filter((f) => cleanCell(f, cells[f]) === null).map((f) => [f, isFigure(f) ? "A number or a dash" : `Up to ${FAST_MAX} letters`]));
    setErrors(bad); setError("");
    if (Object.keys(bad).length) return;
    if (!moved.length) { done(); return; }
    start(async () => {
      const r = await saveFastActionAction({ day, cells: moved.map((field) => ({ row: row.row, field, value: cells[field], was: was[field] })) })
        .catch(() => ({ ok: false as const, error: "Not saved: check your connection, refresh the page and look before saving again." }));
      if (!r.ok) { setError(r.error); return; }
      toast(`${row.work}: saved`);
      done();
    });
  };
  const hint = (f: FastField) => (cells[f] !== own[f] && own[f] ? `Without what is typed today: ${own[f]}` : undefined);
  return (
    <form className="new-reason" onSubmit={(e) => { e.preventDefault(); save(); }}>
      {asks}
      <p className="hd-muted">A target and a remark stay for the days after until you change them. The rest is for this day.</p>
      {FAST_FIELD_IDS.map((f) => (
        <Field key={f} label={FAST_FIELDS[f]} optional={f !== "actual" && f !== "target"} hint={hint(f)} error={errors[f]}>
          <TextInput dir="auto" inputMode={isFigure(f) ? "decimal" : undefined} maxLength={isFigure(f) ? 12 : FAST_MAX} value={cells[f]} disabled={saving} onChange={(e) => { setCells({ ...cells, [f]: e.target.value }); setErrors({ ...errors, [f]: undefined }); }} />
        </Field>
      ))}
      {error && <p role="alert">{error}</p>}
      <div><Button type="submit" variant="main" busy={saving}>Save the row</Button></div>
    </form>
  );
}
