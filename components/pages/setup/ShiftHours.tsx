"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Checkbox, Field, Notice, NumberInput, Section, useToast } from "hadi-ui";
import { Page } from "@/components/pages/Page";
import { saveShiftHours } from "@/app/admin/settings/actions";
import { useLinksAsk } from "@/components/pages/useLinksAsk";
import { fieldError, type Failed } from "@/lib/domain/result";
import { WEEKDAYS, offDayNames, offDaysOf, type ShiftHours as Hours } from "@/lib/domain/shifts";
import { SetupViews, type SetupTab } from "./SetupViews";
import { Strip } from "@/components/pages/strip/Strip";

const FIELDS = [
  ["shiftShortH", "Day shift", "07:00 to 16:00, less the hour's break"], ["shiftLongH", "Night shift", "19:00 to 04:00, less the hour's break"],
  ["overtimeH", "Day overtime", "16:00 to 19:00"], ["nightOvertimeH", "Night overtime", "04:00 to 07:00, on the day its shift started"],
] as const;

/** The hours a shift is worth, and the plant's days off: every man-hour and every working day the app counts reads them. */
export function ShiftHours({ hours, tabs, here }: { hours: Hours; tabs: readonly SetupTab[]; here: string }) {
  const first = { shiftShortH: hours.short, shiftLongH: hours.long, overtimeH: hours.overtime, nightOvertimeH: hours.nightOvertime ?? 3 };
  const router = useRouter(), toast = useToast(), [v, setV] = useState<Record<keyof typeof first, number | null>>(first), [off, setOff] = useState(hours.offDays);
  const [refused, setRefused] = useState<Failed | null>(null), [busy, start] = useTransition();
  const dirty = off !== hours.offDays || FIELDS.some(([k]) => v[k] !== first[k]), empty = FIELDS.find(([k]) => v[k] === null), ask = useLinksAsk(dirty && "The hours typed here");
  const save = () => start(async () => {
    const fd = new FormData();
    for (const [k] of FIELDS) fd.set(k, String(v[k]));
    fd.set("offDays", off);
    const r = await saveShiftHours(fd).catch(() => ({ ok: false as const, code: "error" as const, error: "Not saved: check your connection and try again." }));
    setRefused(r.ok ? null : r);
    if (r.ok) { toast("Saved: every count reads them from now on"); router.refresh(); }
  });
  const days = offDayNames(off);
  return (
    <>
      {ask}
      <Strip label="Factory settings" views={<SetupViews label="Factory settings" tabs={tabs} here={here} />} />
      <Page>
        <form className="new-hours" onSubmit={(e) => { e.preventDefault(); if (dirty && !empty && !busy) save(); }}>
          <Section title="Hours worked in a shift" note="Every man-hour counted reads them. A day recorded before keeps its shift and is counted with the new hours.">
            <div className="new-fix">{FIELDS.map(([k, label, hint]) => <Field key={k} label={label} hint={hint} error={fieldError(refused, k) ?? undefined}><NumberInput min={0} max={24} step={0.25} unit="hours" disabled={busy} value={v[k]} onChange={(x) => setV((o) => ({ ...o, [k]: x }))} /></Field>)}</div>
          </Section>
          <Section title="Days off" note="A day off is no working day: the due days, the papers expected and the missing ones skip it.">
            <div className="new-picks new-days">{WEEKDAYS.map((d) => <Checkbox key={d} label={d} disabled={busy} checked={days.includes(d)} onChange={() => setOff(offDaysOf(days.includes(d) ? days.filter((x) => x !== d) : [...days, d]))} />)}</div>
          </Section>
          {refused && <Notice tone="danger">{refused.error}</Notice>}
          <Button type="submit" variant="main" busy={busy} disabled={!dirty || !!empty} title={empty ? `Give the ${empty[1].toLowerCase()}` : !dirty ? "Nothing is changed yet" : undefined}>Save</Button>
        </form>
      </Page>
    </>
  );
}
