"use client";

import { useState, useTransition } from "react";
import { Button, Checkbox, Combobox, DateInput, Dialog, Field, Notice, NumberInput, Segmented, Select, TextInput, TimeInput } from "hadi-next";
import { addDowntime, updateDowntime } from "@/app/records/downtimeActions";
import { SHIFT_PICKS } from "@/components/logChange";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { factoryDayISO, factoryWallClockMs } from "@/lib/domain/dates";
import { useUnsaved } from "@/components/useUnsaved";
import { DOWNTIME_REASONS, stopDurationLabel } from "@/lib/domain/downtime";
import { stopPeriodBounds } from "@/lib/domain/downtimePeriods";
import { formatDayShort } from "@/lib/domain/format";
import { rosterDeptName, WORK_CENTRE_LABEL, workerCentres, type RosterDept } from "@/lib/domain/shifts";
import type { DowntimeMachine, DowntimeRowDTO } from "@/lib/server/downtime";

const CUSTOM = "custom";

/** A machine stop written or fixed. With clock times its hours are worked out, and with no end it is still stopped; a
 *  paper with no clock time gives its hours and its shift (Beda 16-12, #1031). `resolve`: an open stop's end. */
export function StopForm({ row, resolve = false, day, machines, depts, paper, onClose, onSaved }: { row: DowntimeRowDTO | null; resolve?: boolean; day: string; machines: DowntimeMachine[]; depts: RosterDept[]; /** the photo a new stop was read from */ paper: number | null; onClose: () => void; onSaved: () => void }) {
  const from = row?.dateISO ?? day, [now] = useState(() => new Date());
  const [first] = useState(() => ({
    machineId: row ? (row.machineId === null ? CUSTOM : String(row.machineId)) : "", customName: row && row.machineId === null ? row.machineName : "", customDept: row?.dept ?? (depts.length === 1 ? depts[0] : ""), customCentre: row?.centre ?? "",
    startTime: row?.startTime ?? "", endTime: row?.endTime ?? "", // a stop of an older day opened from its own page most likely ran again on that day
    endDate: resolve ? [factoryDayISO(now), day < from ? from : day].sort()[0] : row?.endDateISO ?? (row?.endTime ? addDaysISO(from, row.endsNextDay ? 1 : 0) : ""), endsNextDay: row?.endsNextDay ?? false,
    hours: row && !row.startTime ? row.hours : null as number | null, shift: row?.shift ?? "", reasonCode: row?.reasonCode ?? "", reason: row?.reason ?? "",
  }));
  const [form, setForm] = useState(first), [clock, setClock] = useState(row ? !!row.startTime : paper === null), [ask, setAsk] = useState<string | null>(null), [anyway, setAnyway] = useState(false), [error, setError] = useState(""), [busy, start] = useTransition();
  useUnsaved(JSON.stringify(form) !== JSON.stringify(first) && "The stop typed here");
  // a field changed is another question: the yes given for the last one does not pass it
  const set = (part: Partial<typeof form>) => { setAsk(null); setAnyway(false); setError(""); setForm((f) => ({ ...f, ...part })); };
  const setTime = (key: "startTime" | "endTime", v: string) => {
    const next = { ...form, [key]: v };
    if (!next.endTime) { next.endDate = ""; next.endsNextDay = false; }
    else {
      // an end before the start is the next day's; an open stop's end keeps the day picked for it
      if (!resolve) next.endDate = addDaysISO(from, next.endTime < next.startTime ? 1 : 0);
      else if (!next.endDate) next.endDate = factoryDayISO(now);
      next.endsNextDay = next.endDate > from;
    }
    set(next);
  };
  const custom = form.machineId === CUSTOM, centres = custom ? workerCentres(form.customDept) : null, wall = factoryWallClockMs(now);
  const bounds = clock ? stopPeriodBounds({ date: from, hours: 0, startTime: form.startTime, endTime: form.endTime, endDate: form.endDate || null, endsNextDay: form.endsNextDay, isOpen: !!form.startTime && !form.endTime }, wall) : null;
  const timed = clock && !!form.startTime && !!bounds && (form.endTime ? bounds.end > bounds.start && bounds.end <= wall : bounds.start <= wall);
  const missing = !row && !(custom ? form.customName.trim() && form.customDept && (!centres || form.customCentre) : form.machineId) ? "its machine"
    : clock ? (!form.startTime ? "when it stopped" : resolve && !form.endTime ? "when it ran again" : !timed ? "an end after the start and not later than now" : "")
    : !form.hours || form.hours <= 0 || form.hours > 24 ? "its hours, up to 24" : !form.shift && !(row && !row.startTime && !row.shift) ? "its shift" : "";
  const need = missing || (!form.reasonCode ? "why it stopped" : "");
  const save = () => start(async () => {
    const fd = new FormData(), sent = clock ? { ...form, hours: "" } : { ...form, startTime: "", endTime: "", endDate: "", endsNextDay: false };
    fd.set("date", from);
    for (const [k, v] of Object.entries(sent)) fd.set(k, String(v ?? ""));
    if (sent.startTime) fd.set("isOpen", String(!sent.endTime));
    if (ask && anyway) fd.set("anyway", ask); // the yes is to this very question
    if (!row && paper !== null) fd.set("paper", String(paper));
    if (row) {
      fd.set("id", String(row.id));
      fd.set("before", JSON.stringify({ hours: row.storedHours ?? row.hours, isOpen: row.isOpen ?? false, endDate: row.endDateISO ?? null, reasonCode: row.reasonCode, reason: row.reason, startTime: row.startTime ?? null, endTime: row.endTime ?? null, endsNextDay: row.endsNextDay ?? false }));
    }
    const r = await (row ? updateDowntime(fd) : addDowntime(fd)).catch(() => ({ ok: false as const, code: undefined, error: "The answer did not come back: refresh the page to see whether it was saved." }));
    if (r.ok) onSaved();
    else if (r.code === "conflict") { setAsk(r.error); setAnyway(false); }
    else setError(r.error);
  });
  return (
    <Dialog open wide title={resolve ? `${row!.machineName} runs again` : row ? `Fix the stop of ${row.machineName}` : `Record a stop on ${formatDayShort(from)}`} dirty={JSON.stringify(form) !== JSON.stringify(first)} onClose={() => { if (!busy) onClose(); }}
      actions={<><Button disabled={busy} onClick={onClose}>Cancel</Button><Button variant="main" busy={busy} disabled={!!need || (!!ask && !anyway)} title={need ? `Give ${need}` : ask && !anyway ? "Tick it, or change the stop" : undefined} onClick={save}>Save</Button></>}>
      <div className="new-change">
      {!row && <div className="new-fix">
        <Field label="Machine"><Combobox label="Machine" placeholder="Pick the machine" value={form.machineId || null} onChange={(v) => set({ machineId: v ?? "", customName: "", customCentre: "" })} options={[...machines.map((m) => ({ value: String(m.id), label: `${m.name}, ${rosterDeptName(m.dept)}` })), { value: CUSTOM, label: "Other equipment, not on the list" }]} /></Field>
        {custom && <><Field label="Its name"><TextInput maxLength={120} value={form.customName} onChange={(e) => set({ customName: e.target.value })} /></Field>
          <Field label="Department"><Select placeholder="Pick" value={form.customDept} options={depts.map((x) => ({ value: x, label: rosterDeptName(x) }))} onChange={(e) => set({ customDept: e.target.value, customCentre: "" })} /></Field>
          {centres && <Field label="Machine group"><Select placeholder="Pick" value={form.customCentre} options={centres.map((c) => ({ value: c, label: WORK_CENTRE_LABEL[c] }))} onChange={(e) => set({ customCentre: e.target.value })} /></Field>}</>}
      </div>}
      {!resolve && <Segmented label="How the paper gives its time" value={clock ? "clock" : "hours"} onChange={(v) => { setClock(v === "clock"); set({}); }} options={[{ value: "clock", label: "Clock times" }, { value: "hours", label: "Hours only" }]} />}
      <div className="new-fix">
        {clock ? <>
          <Field label="Stopped at"><TimeInput value={form.startTime} onChange={(e) => setTime("startTime", e.target.value)} /></Field>
          <Field label="Ran again at" optional={!resolve} hint={resolve ? undefined : "Empty while it is still stopped"}><TimeInput value={form.endTime} onChange={(e) => setTime("endTime", e.target.value)} /></Field>
          {resolve && <DateInput label="On" value={form.endDate} onChange={(v) => { const endDate = v ?? ""; set({ endDate, endsNextDay: endDate > from }); }} />}
          <Field label="Hours"><output>{timed ? (form.endTime ? stopDurationLabel((bounds.end - bounds.start) / 3600000) : `Still stopped, ${stopDurationLabel(Math.max(0, bounds.end - bounds.start) / 3600000)} so far`) : "Worked out from the times"}</output></Field>
        </> : <Field label="Hours"><NumberInput min={0.25} max={24} step={0.25} value={form.hours} onChange={(v) => set({ hours: v })} /></Field>}
        <Field label="Shift" optional={clock}><Select placeholder="Pick" options={SHIFT_PICKS} value={form.shift} onChange={(e) => set({ shift: e.target.value })} /></Field>
        <Field label="Why it stopped"><Select placeholder="Pick" options={DOWNTIME_REASONS.map((r) => ({ value: r.code, label: r.label }))} value={form.reasonCode} onChange={(e) => set({ reasonCode: e.target.value })} /></Field>
        <Field label="Note" optional><TextInput maxLength={200} dir="auto" value={form.reason} onChange={(e) => set({ reason: e.target.value })} /></Field>
      </div>
      {ask && <Notice tone="warning">{ask} <Checkbox label={row ? "Save it all the same" : "Record it all the same"} checked={anyway} onChange={(e) => setAnyway(e.target.checked)} /></Notice>}
      {error && <Notice tone="danger">{error}</Notice>}
      {!row && paper !== null && <p className="hd-muted">It joins the photo open beside.</p>}
      </div>
    </Dialog>
  );
}
