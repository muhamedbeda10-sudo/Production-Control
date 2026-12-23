"use client";

import { Fragment, useEffect, useMemo, useState, useTransition, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, FileImage, History, Pencil, Plus, Trash2, Wrench } from "lucide-react";
import dynamic from "next/dynamic";
import { useSavedFilter } from "@/components/FilterControls";
import { usePaperOnly, usePaperPanel } from "@/components/PaperPanel";
import { PickFoot, useRowPick } from "@/components/RowPick";
import type { MenuEntry } from "@/components/ContextMenu";
import { Button, Checkbox, DateInput, EmptyState, Note } from "@/components/primitives";
import { HoverSelect, type HoverOption } from "@/components/HoverSelect";
import { SAVE_UNCONFIRMED } from "@/components/ui";
import { EmptyRow, TableFrame, Th, useConfirm, useSheet } from "@/components/DataTable";
import type { SheetCols } from "@/lib/domain/sheet";
import { DOWNTIME_REASONS, downtimeLabel, clockMinutes, stopDurationLabel } from "@/lib/domain/downtime";
import { WORK_CENTRE_LABEL, isRosterDept, rosterDeptName, workerCentres, type RosterDept } from "@/lib/domain/shifts";
import { factoryDayISO, factoryWallClockMs } from "@/lib/domain/dates";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { liveStopHours, stopPeriodBounds } from "@/lib/domain/downtimePeriods";
import { formatDate } from "@/lib/domain/format";
import type { DowntimeDay, DowntimeRowDTO } from "@/lib/server/downtime";
import { addDowntime, deleteDowntime, updateDowntime } from "@/app/records/downtimeActions";

type LiveRow = DowntimeRowDTO & { hours: number; dayHours: number };
// the heads sort and filter like a spreadsheet's (components/SheetHead.tsx)
export const COLS: SheetCols<LiveRow> = {
  shift: (r) => r.shift ?? "",
  machine: (r) => r.machineName,
  centre: (r) => (r.centre ? WORK_CENTRE_LABEL[r.centre] : rosterDeptName(r.dept)),
  start: (r) => r.startTime ?? "",
  end: (r) => (r.isOpen ? "Still open" : r.endTime ?? ""),
  duration: (r) => r.hours,
  why: (r) => downtimeLabel(r.reasonCode, r.reason),
  by: (r) => r.recordedBy ?? "",
};

// The day's machine stops: which machine stood, how long, and why — one of the
// plant's codes, so the losses can be counted by cause. The supervisor
// adds a stop as it is known; each line can be deleted on its own.


const SHIFT_PICKS: HoverOption[] = [{ value: "Day", label: "Day" }, { value: "Night", label: "Night" }];
const WHY_PICKS: HoverOption[] = DOWNTIME_REASONS.map((r) => ({ value: r.code, label: r.label }));

const HistoryPanel = dynamic(() => import("@/components/HistoryPanel").then((m) => m.HistoryPanel), { ssr: false });

export function ShiftDowntime({ data, editableDepts }: { data: DowntimeDay; editableDepts: RosterDept[] }) {
  const router = useRouter();
  // the Log's one search (#1003): every column of the stop
  const [q] = useSavedFilter("log.q");
  const [historyOf, setHistoryOf] = useState<LiveRow | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const canRecord = (dept: string) => isRosterDept(dept) && editableDepts.includes(dept);
  const machines = useMemo(() => data.machines.filter((m) => isRosterDept(m.dept) && editableDepts.includes(m.dept)), [data.machines, editableDepts]);
  const [clock, setNow] = useState(() => new Date(data.asOf ?? Date.now()));
  const now = new Date(Math.max(clock.getTime(), data.asOf ? Date.parse(data.asOf) : 0));
  const [closing, setClosing] = useState(false);
  const [editing, setEditing] = useState<DowntimeRowDTO | null>(null);
  const blankForm = () => ({ machineId: "", customName: "", customDept: editableDepts.length === 1 ? editableDepts[0] : "", customCentre: "", startTime: "", endTime: "", endDate: "", endsNextDay: false, hours: "", shift: "", reasonCode: "", reason: "" });
  const [form, setForm] = useState(blankForm);
  // the check's question (ADR 0133: a stop on the same machine, day and shift is recorded) for the form it was asked on:
  // a field changed, or another stop opened, drops it with its tick
  const [ask, setAsk] = useState<{ of: string; why: string } | null>(null);
  const [anyway, setAnyway] = useState(false);
  const askedOf = JSON.stringify([editing?.id ?? null, form]);
  if (ask && ask.of !== askedOf) setAsk(null);
  const asked = ask?.of === askedOf ? ask.why : null;
  // the question comes into view, off the Total row
  useEffect(() => { if (asked) document.querySelector("tr[data-stop-asked]")?.scrollIntoView({ block: "center" }); }, [asked]);
  // the foot's empty row opens a new stop's row (as Production's New row); a double click edits a stop in its own row
  const [adding, setAdding] = useState(false);
  const startDate = editing?.dateISO ?? data.dateISO;
  const period = { date: startDate, hours: 0, startTime: form.startTime, endTime: form.endTime, endDate: form.endDate || null, endsNextDay: form.endsNextDay, isOpen: !!form.startTime && !form.endTime };
  const bounds = stopPeriodBounds(period, factoryWallClockMs(now));
  const open = !!form.startTime && !form.endTime;
  const validStart = clockMinutes(form.startTime) !== null && !!bounds && bounds.start <= factoryWallClockMs(now);
  const timing = form.endTime && form.endDate && bounds && bounds.end > bounds.start && bounds.end <= factoryWallClockMs(now) ? { hours: (bounds.end - bounds.start) / 3600000 } : null;
  const liveRows: LiveRow[] = data.rows.map((r) => ({ ...r, ...liveStopHours(r, data.dateISO, now) }));
  const needle = q.trim().toLowerCase();
  const { shown, open: openPaper } = usePaperPanel();
  const paperOnly = usePaperOnly(liveRows, (r) => r.recording);
  const sheet = useSheet(needle ? paperOnly.rows.filter((r) => [r.machineName, r.machineCode ?? "", r.dept, r.startTime ?? "", r.endTime ?? "", downtimeLabel(r.reasonCode, r.reason), r.reason ?? "", r.recordedBy ?? ""].some((x) => x.toLowerCase().includes(needle))) : paperOnly.rows, COLS, "stops");
  const rows = sheet.rows;
  useEffect(() => {
    if (!data.rows.some((r) => r.isOpen) && !open) return;
    const timer = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(timer);
  }, [data.rows, open]);
  const custom = form.machineId === "custom";
  const centres = workerCentres(form.customDept);
  // no clock time on the paper (Beda 16-12): its duration and shift; an older stop with no shift keeps none
  const untimed = !form.startTime && !form.endTime && !form.endsNextDay;
  const durationOk = untimed && Number(form.hours) > 0 && Number(form.hours) <= 24 && (!!form.shift || (!!editing && !editing.startTime && !editing.shift));
  const changeTime = (key: "startTime" | "endTime", value: string) => setForm((f) => {
    const next = { ...f, [key]: value };
    if (!next.endTime) { next.endDate = ""; next.endsNextDay = false; }
    else {
      // typed in the row (no date cell): an End before the Start is the next day; resolving picks its day
      if (!closing) next.endDate = addDaysISO(startDate, next.endTime < next.startTime ? 1 : 0);
      else if (!next.endDate) next.endDate = factoryDayISO(now);
      next.endsNextDay = next.endDate > startDate;
    }
    return next;
  });
  useEffect(() => {
    if (!editing && !adding) return;
    // the stop's own row turned into its cells (Beda 16-12: typed in the table, as Production)
    const row = document.querySelector<HTMLElement>("tr[data-stop-form]");
    row?.scrollIntoView({ block: "nearest" });
    row?.querySelector<HTMLElement>(closing ? "input[aria-label='Stop end time']" : editing ? "input[aria-label='Stop start time']" : "[data-typed-first] button")?.focus({ preventScroll: true });
  }, [editing, adding, closing]);
  const machinePicks = useMemo<HoverOption[]>(() => [
    ...machines.map((m) => ({ value: String(m.id), label: m.name, group: rosterDeptName(m.dept) })),
    { value: "custom", label: "Other equipment — type a name…", group: "Not on the list" },
  ], [machines]);
  const picked = machines.find((m) => String(m.id) === form.machineId);
  const machineCentre = picked ? rosterDeptName(picked.dept) : "";

  const add = () => {
    const fd = new FormData();
    fd.set("date", startDate);
    for (const [k, v] of Object.entries(form)) fd.set(k, String(v));
    if (form.startTime) fd.set("isOpen", String(!form.endTime));
    if (asked && anyway) fd.set("anyway", asked); // the yes is to this very question
    // a stop added while a paper is open is that paper's (Beda 16-12: what the reader missed is added on its tab)
    if (!editing && shown !== null) fd.set("paper", String(shown));
    if (editing) {
      fd.set("id", String(editing.id));
      fd.set("before", JSON.stringify({ hours: editing.storedHours ?? editing.hours, isOpen: editing.isOpen ?? false, endDate: editing.endDateISO ?? null, reasonCode: editing.reasonCode, reason: editing.reason, startTime: editing.startTime ?? null, endTime: editing.endTime ?? null, endsNextDay: editing.endsNextDay ?? false }));
    }
    setMsg(null);
    start(async () => {
      try {
        const res = editing ? await updateDowntime(fd) : await addDowntime(fd);
        if (res.ok) {
          const m = machines.find((x) => String(x.id) === form.machineId);
          const label = editing?.machineName ?? (custom ? form.customName : m?.name) ?? "the equipment";
          setMsg({ ok: true, text: res.data.isOpen ? `${editing ? "Updated" : "Recorded"} — ${label}: open stop. Add its end when repaired.` : `${editing?.isOpen ? "Resolved" : editing ? "Updated" : "Recorded"} — ${label} stopped for ${stopDurationLabel(res.data.hours)}.` });
          setEditing(null); setClosing(false); setAdding(false);
          setForm(blankForm());
          router.refresh();
        } else if (res.code === "conflict") { setAsk({ of: askedOf, why: res.error }); setAnyway(false); }
        else setMsg({ ok: false, text: res.error });
      } catch { setMsg({ ok: false, text: SAVE_UNCONFIRMED }); }
    });
  };

  const labelOf = (r: LiveRow) => `${r.machineName} · ${stopDurationLabel(r.hours)} · ${downtimeLabel(r.reasonCode, r.reason)}`;
  // one stop or several picked (#952): one question, then each deleted on its own (each audited)
  const remove = async (rs: LiveRow[]) => {
    const mine = rs.filter((r) => canRecord(r.dept));
    if (!mine.length) return;
    const one = mine.length === 1;
    if (!(await confirm({ title: one ? "Delete this stop?" : `Delete ${mine.length} stops?`, body: "Their hours come back to the machines' day and leave the loss counts.", items: mine.map(labelOf), confirmLabel: "Delete", danger: true }))) return;
    start(async () => {
      let done = 0, error = "";
      for (const r of mine) {
        const fd = new FormData();
        fd.set("id", String(r.id));
        const res = await deleteDowntime(fd).catch(() => ({ ok: false as const, error: SAVE_UNCONFIRMED }));
        if (res.ok) done++; else { error = res.error; break; }
      }
      setMsg(error ? { ok: false, text: done ? `${done} deleted, then: ${error}` : error } : { ok: true, text: one ? "Stop deleted." : `${done} stops deleted.` });
      if (done) { if (editing && mine.some((r) => r.id === editing.id)) { setEditing(null); setClosing(false); setForm(blankForm()); } pick.clear(); router.refresh(); }
    });
  };

  const editStop = (r: DowntimeRowDTO, resolve = false) => {
    setEditing(r); setClosing(resolve);
    const from = r.dateISO ?? data.dateISO;
    setForm({ machineId: r.machineId === null ? "custom" : String(r.machineId), customName: r.machineId === null ? r.machineName : "", customDept: r.dept, customCentre: r.centre ?? "", startTime: r.startTime ?? "", endTime: r.endTime ?? "", endDate: resolve ? factoryDayISO(now) : r.endDateISO ?? (r.endTime ? addDaysISO(from, r.endsNextDay ? 1 : 0) : ""), endsNextDay: r.endsNextDay ?? false, hours: r.startTime ? "" : String(r.hours), shift: r.shift ?? "", reasonCode: r.reasonCode ?? "", reason: r.reason ?? "" });
  };
  // the rows worked as in Excel, as on Log › Recorded (#952): double click edits, the right click's menu, Delete
  const pick = useRowPick(rows, {
    // a click opens the paper the stop was read from (#977), as a row of Log › Recorded opens its own
    onOpen: (r) => { if (r.recording && r.recording !== shown) openPaper(r.recording, 0); },
    onEdit: (r) => { if (canRecord(r.dept)) editStop(r); },
    onVoid: (rs) => void remove(rs),
    menu: (rs) => {
      const one = rs.length === 1 ? rs[0] : null, mine = rs.filter((r) => canRecord(r.dept));
      const entries: MenuEntry[] = [{ heading: one ? labelOf(one) : `${rs.length} stops picked` }];
      if (one?.recording) entries.push({ key: "paper", label: "Show its paper", icon: FileImage, onSelect: () => openPaper(one.recording!, 0) });
      if (one && canRecord(one.dept)) {
        if (one.isOpen) entries.push({ key: "resolve", label: "Resolve…", icon: CheckCircle2, onSelect: () => editStop(one, true) });
        entries.push({ key: "edit", label: "Edit…", icon: Pencil, hint: "Or double-click the row (E)", onSelect: () => editStop(one) });
      }
      if (one) entries.push({ key: "history", label: "History", icon: History, onSelect: () => setHistoryOf(one) });
      if (mine.length) entries.push({ sep: true }, { key: "delete", label: mine.length === 1 ? "Delete…" : `Delete ${mine.length} stops…`, icon: Trash2, danger: true, hint: "Delete", onSelect: () => void remove(mine) });
      return entries;
    },
  });
  const ready = (editing || (custom ? form.customName.trim() && form.customDept && (!centres || form.customCentre) : form.machineId)) && (timing || (open && validStart) || durationOk) && (!closing || !!form.endTime) && form.reasonCode;

  const cancel = () => { setEditing(null); setClosing(false); setAdding(false); setForm(blankForm()); };
  // the stop being typed or edited: a plain grid row, one cell a column, as Production's typed row (Beda 16-12: no form,
  // no buttons): Enter saves, Escape cancels; the hours come from Start and End, or are typed when the paper has no clock time
  const missing = !(editing || (custom ? form.customName.trim() && form.customDept && (!centres || form.customCentre) : form.machineId)) ? "its machine"
    : form.startTime || form.endTime ? (closing && !form.endTime ? "its End" : !(timing || (open && validStart)) ? "a Start before an End no later than now" : !form.reasonCode ? "its Why" : "")
    : !form.hours ? "its Start (and End), or its Hours and Shift" : !durationOk ? "its Shift, and Hours from 0.25 to 24" : !form.reasonCode ? "its Why" : "";
  const keys = (e: ReactKeyboardEvent) => {
    if (e.key === "Enter" && !e.defaultPrevented && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      if (pending || (asked && !anyway)) return;
      if (ready) add(); else setMsg({ ok: false, text: `Give ${missing || "the stop's fields"}, then Enter.` });
    } else if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); cancel(); }
  };
  const formRow = (key: string) => (
    <Fragment key={key}>
    <tr className="row-typed" data-stop-form="" data-own-click="" onKeyDown={keys} title="Enter saves · Escape cancels">
      <td data-typed-first=""><HoverSelect hover={false} label="Stop shift" value={form.shift} options={SHIFT_PICKS} onChange={(v) => setForm((f) => ({ ...f, shift: v }))} display={form.shift || "—"} disabled={pending} /></td>
      <td>
        {editing ? <span className="code-chip">{editing.machineName}</span> : custom ? (
          <input type="text" value={form.customName} onChange={(e) => setForm((f) => ({ ...f, customName: e.target.value }))} maxLength={120} aria-label="Unlisted equipment name" placeholder="Equipment name" className="ctl cell-inline" disabled={pending} autoFocus />
        ) : (
          <HoverSelect hover={false} label="Machine" value={form.machineId} options={machinePicks} onChange={(v) => setForm((f) => ({ ...f, machineId: v, customName: "", customCentre: "" }))} display={machines.find((m) => String(m.id) === form.machineId)?.name ?? "—"} disabled={pending} />
        )}
      </td>
      <td className="max-md:hidden">
        {!editing && custom ? (
          <span className="inline-flex gap-1">
            <HoverSelect hover={false} label="Equipment department" value={form.customDept} options={editableDepts.map((d) => ({ value: d, label: rosterDeptName(d) }))} onChange={(v) => setForm((f) => ({ ...f, customDept: v, customCentre: "" }))} display={form.customDept ? rosterDeptName(form.customDept) : "—"} disabled={pending} />
            {centres && <HoverSelect hover={false} label="Equipment work centre" value={form.customCentre} options={centres.map((c) => ({ value: c, label: WORK_CENTRE_LABEL[c] }))} onChange={(v) => setForm((f) => ({ ...f, customCentre: v }))} display={form.customCentre ? WORK_CENTRE_LABEL[form.customCentre as keyof typeof WORK_CENTRE_LABEL] : "—"} disabled={pending} />}
          </span>
        ) : <span className="text-muted">{editing ? (editing.centre ? WORK_CENTRE_LABEL[editing.centre] : rosterDeptName(editing.dept)) : machineCentre}</span>}
      </td>
      <td><input type="time" step={60} value={form.startTime} onChange={(e) => changeTime("startTime", e.target.value)} aria-label="Stop start time" className="ctl cell-inline tabnum ltr" disabled={pending} /></td>
      <td>
        <span className="inline-flex items-center gap-1" title="Blank while it is still stopped">
          <input type="time" step={60} value={form.endTime} onChange={(e) => changeTime("endTime", e.target.value)} aria-label="Stop end time" className="ctl cell-inline tabnum ltr" disabled={pending} />
          {closing && form.endTime && <DateInput compact aria-label="Stop end date" min={startDate} max={factoryDayISO(now)} value={form.endDate} onChange={(e) => setForm((f) => ({ ...f, endDate: e.target.value, endsNextDay: e.target.value > startDate }))} disabled={pending} />}
        </span>
      </td>
      <td className="text-right tabnum font-bold whitespace-nowrap">
        {untimed ? (
          <input type="number" min={0.25} max={24} step={0.25} value={form.hours} onChange={(e) => setForm((f) => ({ ...f, hours: e.target.value }))} aria-label="Stop hours (no clock time)" title="No clock time on the paper: its hours and its shift" className="ctl cell-inline tabnum text-right w-20" disabled={pending} />
        ) : <output aria-label="Calculated stop duration">{open && validStart ? `Open · ${bounds && bounds.end > bounds.start ? stopDurationLabel((bounds.end - bounds.start) / 3600000) : "just started"}` : timing ? stopDurationLabel(timing.hours) : "—"}</output>}
      </td>
      <td>
        <span className="inline-flex items-center gap-1">
          <HoverSelect hover={false} label="Why it stopped" value={form.reasonCode} options={WHY_PICKS} onChange={(v) => setForm((f) => ({ ...f, reasonCode: v }))} display={DOWNTIME_REASONS.find((r) => r.code === form.reasonCode)?.label ?? "—"} disabled={pending} />
          <input type="text" value={form.reason} onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))} aria-label="Note" placeholder="Note" maxLength={200} dir="auto" className="ctl cell-inline min-w-24" disabled={pending} />
        </span>
      </td>
      <td className="text-muted max-md:hidden">{editing?.recordedBy ?? ""}</td>
    </tr>
    {asked && (
      <tr className="row-typed" data-stop-asked="" data-own-click="" onKeyDown={keys}>
        <td colSpan={8}>
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-warn-fg" role="alert">{asked}</span>
            <Checkbox warn label={editing ? "Save anyway" : "Record anyway"} checked={anyway} onChange={(e) => setAnyway(e.target.checked)} disabled={pending} />
            <Button size="sm" variant="primary" busy={pending} busyLabel="Saving…" disabled={!anyway} title={anyway ? undefined : "Tick it, change the stop, or Escape"} onClick={add}>Save</Button>
          </span>
        </td>
      </tr>
    )}
    </Fragment>
  );
  const canAdd = editableDepts.length > 0;

  return (
    <div className="space-y-3">
      {confirmDialog}
      <Note msg={msg} />
      {data.rows.length === 0 && !canAdd ? (
        <div className="dt-note" role="status">
          <EmptyState compact icon={Wrench} title="No machine stopped this day" hint="Recording stops needs the department's shift-log permission." />
        </div>
      ) : (
        <>
          <section className="overflow-hidden">
            <TableFrame sheet={sheet}>
              <table className="table-cards w-full text-sm log-fill">
                <thead>
                  <tr>
                    <Th label="Shift" col="shift" />
                    <Th label="Machine" col="machine" />
                    <Th label="Centre" col="centre" className="max-md:hidden" />
                    <Th label="Start" col="start" />
                    <Th label="End" col="end" />
                    <Th label="Hours" col="duration" num className="text-right" />
                    <Th label="Why" col="why" />
                    <Th label="By" col="by" className="max-md:hidden" />
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 && !adding && <EmptyRow span={8}>{paperOnly.none ?? <span className="text-muted">No machine stopped this day.</span>}</EmptyRow>}
                  {rows.map((r) => editing?.id === r.id ? formRow(`edit-${r.id}`) : (
                    <tr key={r.id} {...pick.rowProps(r)} title={[r.reasonCode ? r.reason : null, r.recording != null ? "A click opens its paper" : null].filter(Boolean).join(" · ") || undefined} className={[pick.rowProps(r).className, shown !== null && r.recording === shown && "paper-shown"].filter(Boolean).join(" ") || undefined}>
                      <td className="px-2">{r.shift ?? ""}</td>
                      <td className="px-2 whitespace-nowrap"><span className="code-chip">{r.machineName}</span>{(r.machineId === null || r.machineCode) && <span className="text-muted ms-1">{r.machineId === null ? "Not on the list" : r.machineCode}</span>}{r.isOpen && canRecord(r.dept) && <div className="md:hidden py-1"><button type="button" className="hd-btn hd-btn-main" disabled={pending} aria-label={`Resolve stop of ${r.machineName}`} onClick={() => editStop(r, true)}>Resolve</button></div>}</td>
                      <td className="px-2 text-muted max-md:hidden">{r.centre ? WORK_CENTRE_LABEL[r.centre] : rosterDeptName(r.dept)}</td>
                      <td className="px-2 whitespace-nowrap tabnum">{r.startTime ?? <span className="text-muted text-xs">no clock time</span>}{r.dateISO && r.dateISO !== data.dateISO && <span className="block text-xs text-muted">{formatDate(r.dateISO)}</span>}</td>
                      <td className="px-2 whitespace-nowrap tabnum">{r.isOpen ? <span className="text-warn-fg">Still open</span> : r.endTime ?? ""}{!r.isOpen && r.endTime && (r.endDateISO && r.endDateISO !== (r.dateISO ?? data.dateISO) ? <span className="text-muted ms-1">({formatDate(r.endDateISO)})</span> : r.endsNextDay && <span className="text-muted ms-1">(+1 day)</span>)}</td>
                      <td className="px-2 text-right tabnum font-bold whitespace-nowrap">{stopDurationLabel(r.hours)}{(r.isOpen || (r.endDateISO && r.endDateISO !== (r.dateISO ?? data.dateISO)) || (r.dateISO && r.dateISO !== data.dateISO)) && <span className="block text-xs text-muted font-normal">{r.isOpen ? "so far · " : ""}{stopDurationLabel(r.dayHours)} this day</span>}</td>
                      <td className="px-2">{downtimeLabel(r.reasonCode, r.reason)}</td>
                      <td className="px-2 text-muted max-md:hidden">{r.recordedBy ?? ""}</td>
                    </tr>
                  ))}
                  {adding && !editing && formRow("new")}
                  {canAdd && !adding && !editing && (
                    <tr className="row-typed-new" data-own-click="">
                      <td colSpan={8}>
                        <span className="inline-flex flex-wrap items-center gap-2">
                          <button type="button" className="hd-btn hd-btn-quiet" onClick={() => { setForm(blankForm()); setAdding(true); }}><Plus size={14} aria-hidden />New row</button>
                          <span className="text-muted text-sm">{shown !== null ? "joins the paper open beside" : "a machine stop"} · Enter saves, Escape cancels</span>
                        </span>
                      </td>
                    </tr>
                  )}
                </tbody>
                <PickFoot shown={rows.length} picked={pick.picked.length}>{(which) => {
                  const rs = which === "total" ? rows : pick.picked;
                  return (
                    <>
                      <td className="px-2" colSpan={5}>{which === "total" ? (paperOnly.only ? "This paper" : "Total") : "Picked"} · {rs.length} stop{rs.length === 1 ? "" : "s"}{which === "total" && paperOnly.toggle}</td>
                      <td className="px-2 text-right tabnum font-bold whitespace-nowrap">{stopDurationLabel(rs.reduce((t, r) => t + r.dayHours, 0))}<span className="block text-xs text-muted font-normal">this day</span></td>
                      <td colSpan={2} />
                    </>
                  );
                }}</PickFoot>
              </table>
            </TableFrame>
            {pick.menu}
            {historyOf && <HistoryPanel title={labelOf(historyOf)} query={`table=MachineDowntime&id=${historyOf.id}`} onClose={() => setHistoryOf(null)} />}
          </section>
        </>
      )}
    </div>
  );
}
