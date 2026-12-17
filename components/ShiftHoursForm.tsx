"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveShiftHours } from "@/app/admin/settings/actions";
import { Clock } from "lucide-react";
import { Checkbox, FieldLabel, FormError } from "@/components/primitives";
import { fieldError, type Failed } from "@/lib/domain/result";
import { WEEKDAYS, offDayNames, offDaysOf } from "@/lib/domain/shifts";

// The hours the plant's shifts are worth. Every man-hour the app counts is
// measured with these — the shift log's day, a machine's crew — so they live
// here rather than in the code. Beside them the plant's days off (ADR 0083: once
// the sheet's Lists tab), which every working-day count reads.
// The CODE a day was recorded under never changes; only what it is worth
// does, and it applies from now on wherever hours are read.

export function ShiftHoursForm({ short, long, overtime, nightOvertime = 3, offDays, compact = false }: {
  short: number; long: number; overtime: number; nightOvertime?: number; offDays: string;
  /** Embed the fields where a caller supplies its own heading and explanation. */
  compact?: boolean;
}) {
  const router = useRouter();
  const initial = { shiftShortH: String(short), shiftLongH: String(long), overtimeH: String(overtime), nightOvertimeH: String(nightOvertime), offDays };
  const [v, setV] = useState(initial);
  const [pending, start] = useTransition();
  const [saved, setSaved] = useState(false);
  const [refused, setRefused] = useState<Failed | null>(null);
  const dirty = (Object.keys(initial) as (keyof typeof initial)[]).some((k) => v[k] !== initial[k]);
  const toggleDay = (day: string) => setV((x) => { const off = offDayNames(x.offDays); return { ...x, offDays: offDaysOf(off.includes(day) ? off.filter((d) => d !== day) : [...off, day]) }; });

  const field = (k: keyof typeof v, label: string, hint: string) => (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-bold">{label}</span>
      <span className="inline-flex items-center gap-1">
        <input
          type="number" min={0} max={24} step={0.25} inputMode="decimal"
          value={v[k]}
          disabled={pending}
          onChange={(e) => setV((x) => ({ ...x, [k]: e.target.value }))}
          aria-invalid={fieldError(refused, k) ? true : undefined}
          className="ctl font-bold tabnum w-24 ltr"
        />
        <span className="text-xs text-muted">hours</span>
      </span>
      <span className="text-label text-muted">{hint}</span>
    </label>
  );

  const body = (
    <>
      <div className="flex flex-wrap gap-4">
        {field("shiftShortH", "Day working hours", "07:00–16:00 less the 1 h break")}
        {field("shiftLongH", "Night working hours", "19:00–04:00 less the 1 h break")}
        {field("overtimeH", "Day overtime", "16:00–19:00")}
        {field("nightOvertimeH", "Night overtime", "04:00–07:00 next day; booked to the shift start date")}
      </div>
      <fieldset className="mt-3">
        <FieldLabel as="legend">Days off</FieldLabel>
        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1">
          {WEEKDAYS.map((d) => <Checkbox key={d} label={d} checked={offDayNames(v.offDays).includes(d)} disabled={pending} onChange={() => toggleDay(d)} />)}
        </div>
        <span className="text-label text-muted">Every working-day count reads them: the due-day warning, the paper gaps, the papers expected.</span>
      </fieldset>
      <div className="flex items-center gap-2 mt-3">
        <button
          type="button"
          className="btn btn-sm btn-primary"
          disabled={pending || !dirty}
          onClick={() => {
            const fd = new FormData();
            for (const [k, val] of Object.entries(v)) fd.set(k, val);
            setSaved(false);
            setRefused(null);
            start(async () => {
              const res = await saveShiftHours(fd);
              setSaved(res.ok);
              setRefused(res.ok ? null : res);
              if (res.ok) router.refresh();
            });
          }}
        >
          {pending ? "Saving…" : "Save"}
        </button>
        {saved && <span role="status" className="text-sm font-semibold text-ok-fg">Saved — they apply everywhere from now on.</span>}
        <FormError error={refused} />
      </div>
    </>
  );

  if (compact) return body;

  return (
    <section className="bg-surface border border-frame rounded-xl p-4">
      <h2 className="text-base font-bold"><Clock size={15} className="inline -mt-0.5 me-1.5" aria-hidden />Shift hours</h2>
      <p className="explain text-xs text-muted mt-0.5 mb-3">
        Net working hours after the one-hour break, plus optional overtime: day 16:00–19:00, night 04:00–07:00. Every man-hour the app counts uses
        these: the day’s total per department and the crew on a machine.
        Days already recorded keep the shift they were recorded under and are re-counted with the new hours.
      </p>
      {body}
    </section>
  );
}
