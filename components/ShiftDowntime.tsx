"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, FileImage, History, Pencil, Plus, Trash2, Wrench } from "lucide-react";
import dynamic from "next/dynamic";
import { useSavedFilter } from "@/components/FilterControls";
import { PaperLinks, usePaperPanel } from "@/components/PaperPanel";
import { PickFoot, useRowPick } from "@/components/RowPick";
import type { MenuEntry } from "@/components/ContextMenu";
import { DateInput, EmptyState, Note, Select } from "@/components/primitives";
import { Badge } from "@/components/Badge";
import { SAVE_UNCONFIRMED } from "@/components/ui";
import { TableFrame, Th, useConfirm, useSheet } from "@/components/DataTable";
import type { SheetCols } from "@/lib/domain/sheet";
import { DOWNTIME_REASONS, downtimeLabel, clockMinutes, stopDurationLabel } from "@/lib/domain/downtime";
import { WORK_CENTRE_LABEL, isRosterDept, rosterDeptName, workerCentres, type RosterDept } from "@/lib/domain/shifts";
import { factoryDayISO, factoryWallClockMs } from "@/lib/domain/dates";
import { addDaysISO } from "@/lib/domain/dateSlicer";
import { liveStopHours, stopPeriodBounds } from "@/lib/domain/downtimePeriods";
import { formatDate } from "@/lib/domain/format";
import type { DowntimeDay, DowntimeRowDTO } from "@/lib/server/downtime";
import { addDowntime, deleteDowntime, updateDowntime } from "@/app/shifts/downtimeActions";

type LiveRow = DowntimeRowDTO & { hours: number; dayHours: number };
// the heads sort and filter like a spreadsheet's (components/SheetHead.tsx)
export const COLS: SheetCols<LiveRow> = {
  machine: (r) => r.machineName,
  centre: (r) => (r.centre ? WORK_CENTRE_LABEL[r.centre] : rosterDeptName(r.dept)),
  status: (r) => (r.isOpen ? "Open" : "Resolved"),
  time: (r) => r.startTime ?? "",
  duration: (r) => r.hours,
  why: (r) => downtimeLabel(r.reasonCode, r.reason),
  note: (r) => (r.reasonCode ? r.reason ?? "" : ""),
  by: (r) => r.recordedBy ?? "",
  paper: (r) => (r.recording ? String(r.recording) : ""),
};

// The day's machine stops: which machine stood, how long, and why — one of the
// plant's codes, so the losses can be counted by cause. The supervisor
// adds a stop as it is known; each line can be deleted on its own.


const HistoryModal = dynamic(() => import("@/components/HistoryModal").then((m) => m.HistoryModal), { ssr: false });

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
  const editor = useRef<HTMLDivElement>(null);
  const [clock, setNow] = useState(() => new Date(data.asOf ?? Date.now()));
  const now = new Date(Math.max(clock.getTime(), data.asOf ? Date.parse(data.asOf) : 0));
  const [closing, setClosing] = useState(false);
  const [editing, setEditing] = useState<DowntimeRowDTO | null>(null);
  const blankForm = () => ({ machineId: "", customName: "", customDept: editableDepts.length === 1 ? editableDepts[0] : "", customCentre: "", startTime: "", endTime: "", endDate: "", endsNextDay: false, reasonCode: "", reason: "" });
  const [form, setForm] = useState(blankForm);
  const startDate = editing?.dateISO ?? data.dateISO;
  const period = { date: startDate, hours: 0, startTime: form.startTime, endTime: form.endTime, endDate: form.endDate || null, endsNextDay: form.endsNextDay, isOpen: !!form.startTime && !form.endTime };
  const bounds = stopPeriodBounds(period, factoryWallClockMs(now));
  const open = !!form.startTime && !form.endTime;
  const validStart = clockMinutes(form.startTime) !== null && !!bounds && bounds.start <= factoryWallClockMs(now);
  const timing = form.endTime && form.endDate && bounds && bounds.end > bounds.start && bounds.end <= factoryWallClockMs(now) ? { hours: (bounds.end - bounds.start) / 3600000 } : null;
  const liveRows: LiveRow[] = data.rows.map((r) => ({ ...r, ...liveStopHours(r, data.dateISO, now) }));
  const needle = q.trim().toLowerCase();
  const sheet = useSheet(needle ? liveRows.filter((r) => [r.machineName, r.machineCode ?? "", r.dept, r.startTime ?? "", r.endTime ?? "", downtimeLabel(r.reasonCode, r.reason), r.reason ?? "", r.recordedBy ?? ""].some((x) => x.toLowerCase().includes(needle))) : liveRows, COLS, "stops");
  useEffect(() => {
    if (!data.rows.some((r) => r.isOpen) && !open) return;
    const timer = window.setInterval(() => setNow(new Date()), 30000);
    return () => window.clearInterval(timer);
  }, [data.rows, open]);
  const custom = form.machineId === "custom";
  const centres = workerCentres(form.customDept);
  const legacy = !!editing && !editing.startTime && !form.startTime && !form.endTime && !form.endsNextDay;
  const changeTime = (key: "startTime" | "endTime", value: string) => setForm((f) => {
    const next = { ...f, [key]: value };
    if (!next.endTime) { next.endDate = ""; next.endsNextDay = false; }
    else {
      if (!next.endDate) next.endDate = closing ? factoryDayISO(now) : addDaysISO(startDate, next.endTime < next.startTime ? 1 : 0);
      else if (!closing && next.endDate === startDate && next.endTime < next.startTime) next.endDate = addDaysISO(startDate, 1);
      next.endsNextDay = next.endDate > startDate;
    }
    return next;
  });
  useEffect(() => {
    if (!editing) return;
    editor.current?.scrollIntoView({ block: "nearest" });
    editor.current?.querySelector<HTMLInputElement>(closing ? "input[aria-label='Stop end time']" : "input[aria-label='Stop start time']")?.focus({ preventScroll: true });
  }, [editing, closing]);
  const byDept = useMemo(() => {
    const groups = new Map<string, typeof machines>();
    for (const m of machines) groups.set(m.dept, [...(groups.get(m.dept) ?? []), m]);
    return [...groups.entries()];
  }, [machines]);
  const { shown, open: openPaper } = usePaperPanel();

  const add = () => {
    const fd = new FormData();
    fd.set("date", startDate);
    for (const [k, v] of Object.entries(form)) fd.set(k, String(v));
    if (form.startTime) fd.set("isOpen", String(!form.endTime));
    // a stop added while a paper is open is that paper's (Beda 16-12: what the reader missed is added on its tab)
    if (!editing && shown !== null) fd.set("paper", String(shown));
    if (editing) {
      fd.set("id", String(editing.id));
      fd.set("before", JSON.stringify({ hours: editing.storedHours ?? editing.hours, isOpen: editing.isOpen ?? false, endDate: editing.endDateISO ?? null, reasonCode: editing.reasonCode, reason: editing.reason, startTime: editing.startTime ?? null, endTime: editing.endTime ?? null, endsNextDay: editing.endsNextDay ?? false }));
      if (legacy) fd.set("hours", String(editing.hours));
    }
    setMsg(null);
    start(async () => {
      try {
        const res = editing ? await updateDowntime(fd) : await addDowntime(fd);
        if (res.ok) {
          const m = machines.find((x) => String(x.id) === form.machineId);
          const label = editing?.machineName ?? (custom ? form.customName : m?.name) ?? "the equipment";
          setMsg({ ok: true, text: res.data.isOpen ? `${editing ? "Updated" : "Recorded"} — ${label}: open stop. Add its end when repaired.` : `${editing?.isOpen ? "Resolved" : editing ? "Updated" : "Recorded"} — ${label} stopped for ${stopDurationLabel(res.data.hours)}.` });
          setEditing(null); setClosing(false);
          setForm(blankForm());
          router.refresh();
        } else setMsg({ ok: false, text: res.error });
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
    setForm({ machineId: r.machineId === null ? "custom" : String(r.machineId), customName: r.machineId === null ? r.machineName : "", customDept: r.dept, customCentre: r.centre ?? "", startTime: r.startTime ?? "", endTime: r.endTime ?? "", endDate: resolve ? factoryDayISO(now) : r.endDateISO ?? (r.endTime ? addDaysISO(from, r.endsNextDay ? 1 : 0) : ""), endsNextDay: r.endsNextDay ?? false, reasonCode: r.reasonCode ?? "", reason: r.reason ?? "" });
  };
  // the rows worked as in Excel, as on Log › Recorded (#952): double click edits, the right click's menu, Delete
  const pick = useRowPick(sheet.rows, {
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
  const ready = (editing || (custom ? form.customName.trim() && form.customDept && (!centres || form.customCentre) : form.machineId)) && (timing || (open && validStart) || legacy) && (!closing || !!form.endTime) && form.reasonCode;

  return (
    <div className="space-y-3">
      {confirmDialog}

      {(editableDepts.length > 0 || editing) && (
        <div ref={editor} className="toolbar !mb-0">
          {editing && <p className="text-xs font-semibold px-3 pt-2">{closing ? "Resolve" : "Editing"} {editing.machineName} · Started {formatDate(startDate)}</p>}
          <div className="toolbar-row">
            <Select compact value={form.machineId} onChange={(e) => setForm((f) => ({ ...f, machineId: e.target.value, customName: "", customCentre: "" }))} aria-label="Machine" disabled={pending || !!editing}>
              <option value="">Machine…</option>
              <option value="custom">Other equipment — type a name…</option>
              {editing?.machineId && !machines.some((m) => m.id === editing.machineId) && <option value={editing.machineId}>{editing.machineName}</option>}
              {byDept.map(([dept, ms]) => (
                <optgroup key={dept} label={rosterDeptName(dept)}>
                  {ms.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </optgroup>
              ))}
            </Select>
            {custom && <>
              <input type="text" value={form.customName} onChange={(e) => setForm((f) => ({ ...f, customName: e.target.value }))} maxLength={120} aria-label="Unlisted equipment name" placeholder="Equipment name…" className="ctl min-w-40" disabled={pending || !!editing} />
              <Select compact aria-label="Equipment department" value={form.customDept} onChange={(e) => setForm((f) => ({ ...f, customDept: e.target.value, customCentre: "" }))} disabled={pending || !!editing}><option value="">Department…</option>{editableDepts.map((d) => <option key={d} value={d}>{rosterDeptName(d)}</option>)}</Select>
              {centres && <Select compact aria-label="Equipment work centre" value={form.customCentre} onChange={(e) => setForm((f) => ({ ...f, customCentre: e.target.value }))} disabled={pending || !!editing}><option value="">Work centre…</option>{centres.map((c) => <option key={c} value={c}>{WORK_CENTRE_LABEL[c]}</option>)}</Select>}
            </>}
            <label className="text-xs font-semibold text-muted">From<input type="time" step={60} value={form.startTime} onChange={(e) => changeTime("startTime", e.target.value)} aria-label="Stop start time" className="ctl block tabnum ltr" disabled={pending} /></label>
            <label className="text-xs font-semibold text-muted">To (when resolved)<input type="time" step={60} value={form.endTime} onChange={(e) => changeTime("endTime", e.target.value)} aria-label="Stop end time" className="ctl block tabnum ltr" disabled={pending} /></label>
            {form.endTime && <button type="button" aria-label="Leave end time unknown" className="btn btn-ghost btn-sm" disabled={pending} onClick={() => { setClosing(false); changeTime("endTime", ""); }}>Still open</button>}
            {form.endTime && <label className="text-xs font-semibold text-muted">End date<DateInput compact aria-label="Stop end date" min={startDate} max={factoryDayISO(now)} value={form.endDate} onChange={(e) => setForm((f) => ({ ...f, endDate: e.target.value, endsNextDay: e.target.value > startDate }))} className="block" disabled={pending} /></label>}
            <output aria-label="Calculated stop duration" className="text-sm font-semibold tabnum whitespace-nowrap">{open && validStart ? `Open · ${bounds && bounds.end > bounds.start ? `${stopDurationLabel((bounds.end - bounds.start) / 3600000)} elapsed` : "just started"}` : timing ? stopDurationLabel(timing.hours) : legacy ? stopDurationLabel(editing.hours) : "—"}</output>
            <Select compact value={form.reasonCode} onChange={(e) => setForm((f) => ({ ...f, reasonCode: e.target.value }))} aria-label="Why it stopped" disabled={pending}>
              <option value="">Why…</option>
              {DOWNTIME_REASONS.map((r) => <option key={r.code} value={r.code}>{r.label}</option>)}
            </Select>
            <input type="text" value={form.reason} onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))} aria-label="Note" placeholder="Note (optional)" maxLength={200} dir="auto" className="ctl min-w-[12rem] flex-1" disabled={pending} />
            <button type="button" className="btn btn-primary btn-sm" disabled={pending || !ready} onClick={add}>
              {editing ? <Pencil size={14} aria-hidden /> : <Plus size={14} aria-hidden />}{editing?.isOpen && form.endTime ? "Save resolution" : editing ? "Save stop changes" : open ? "Save open stop" : shown !== null ? "Add stop to this paper" : "Add stop"}
            </button>
            {editing && <button type="button" disabled={pending} className="btn btn-ghost btn-sm" onClick={() => { setEditing(null); setClosing(false); setForm(blankForm()); }}>Cancel edit</button>}
          </div>
          <p className="explain px-3 pb-2 text-xs text-muted">Leave To blank while the problem is unresolved. Use Resolve later to record its actual end time and date.{editing && <span> Started {formatDate(startDate)}.</span>}{legacy && ` This older stop has duration only (${stopDurationLabel(editing.hours)}). Keep both times blank to retain it, or enter the actual start.`}{form.startTime && form.endTime && !timing && <span className="block text-bad-fg">The actual end must be after the start and no later than now. Check the end date.</span>}</p>
        </div>
      )}
      <Note msg={msg} />

      {data.rows.length === 0 ? (
        <div className="dt-note" role="status">
          <EmptyState compact icon={Wrench} title="No machine stopped this day" hint={editableDepts.length > 0 ? "Choose equipment or type an unlisted name, then record its start. Leave To blank until it is repaired." : "Recording stops needs the department's shift-log permission."} />
        </div>
      ) : (
        <>
          <section className="bg-surface border rounded-xl overflow-hidden">
            <TableFrame sheet={sheet}>
              <table className="table-cards w-full text-sm">
                <thead>
                  <tr>
                    <Th label="Machine" col="machine" />
                    <Th label="Centre" col="centre" className="max-md:hidden" />
                    <Th label="Status" col="status" />
                    <Th label="Time range" col="time" />
                    <Th label="Duration" col="duration" num className="text-right" />
                    <Th label="Why" col="why" />
                    <Th label="Note" col="note" className="max-md:hidden" />
                    <Th label="By" col="by" className="max-md:hidden" />
                    <Th label="Paper" col="paper" className="max-md:hidden" />
                  </tr>
                </thead>
                <tbody>
                  {sheet.rows.map((r) => (
                    <tr key={r.id} {...pick.rowProps(r)} className={[pick.rowProps(r).className, shown !== null && r.recording === shown && "paper-shown"].filter(Boolean).join(" ") || undefined}>
                      <td className="px-2 whitespace-nowrap"><span className="code-chip">{r.machineName}</span>{(r.machineId === null || r.machineCode) && <span className="text-muted ms-1">{r.machineId === null ? "Not on the list" : r.machineCode}</span>}{r.isOpen && canRecord(r.dept) && <div className="md:hidden py-1"><button type="button" className="btn btn-sm btn-primary" disabled={pending} aria-label={`Resolve stop of ${r.machineName}`} onClick={() => editStop(r, true)}>Resolve</button></div>}</td>
                      <td className="px-2 text-muted max-md:hidden">{r.centre ? WORK_CENTRE_LABEL[r.centre] : rosterDeptName(r.dept)}</td>
                      <td className="px-2"><Badge tone={r.isOpen ? "danger" : "neutral"}>{r.isOpen ? "Open" : "Resolved"}</Badge></td>
                      <td className="px-2 whitespace-nowrap tabnum">{r.dateISO && r.dateISO !== data.dateISO && <span className="block text-xs text-muted">Started {formatDate(r.dateISO)}</span>}{r.isOpen ? <>{r.startTime} → <span className="text-warn-fg">Still open</span></> : r.startTime && r.endTime ? <>{r.startTime} → {r.endTime}{r.endDateISO && r.endDateISO !== (r.dateISO ?? data.dateISO) ? <span className="text-muted ms-1">({formatDate(r.endDateISO)})</span> : r.endsNextDay && <span className="text-muted ms-1">(+1 day)</span>}</> : <span className="text-muted text-xs">Duration only</span>}</td>
                      <td className="px-2 text-right tabnum font-bold whitespace-nowrap">{stopDurationLabel(r.hours)}{(r.isOpen || (r.endDateISO && r.endDateISO !== (r.dateISO ?? data.dateISO)) || (r.dateISO && r.dateISO !== data.dateISO)) && <span className="block text-xs text-muted font-normal">{r.isOpen ? "so far · " : ""}{stopDurationLabel(r.dayHours)} this day</span>}</td>
                      <td className="px-2">{downtimeLabel(r.reasonCode, r.reason)}</td>
                      <td className="px-2 text-muted max-md:hidden" dir="auto">{r.reasonCode ? r.reason ?? "" : ""}</td>
                      <td className="px-2 text-muted max-md:hidden">{r.recordedBy ?? ""}</td>
                      <td className="px-2 max-md:hidden">{r.recording ? <PaperLinks recording={r.recording} /> : <span className="text-muted">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
                <PickFoot shown={sheet.rows.length} picked={pick.picked.length}>{(which) => {
                  const rs = which === "total" ? sheet.rows : pick.picked;
                  return (
                    <>
                      <td className="px-2" colSpan={4}>{which === "total" ? "Total" : "Picked"} · {rs.length} stop{rs.length === 1 ? "" : "s"}</td>
                      <td className="px-2 text-right tabnum font-bold whitespace-nowrap">{stopDurationLabel(rs.reduce((t, r) => t + r.dayHours, 0))}<span className="block text-xs text-muted font-normal">this day</span></td>
                      <td colSpan={4} />
                    </>
                  );
                }}</PickFoot>
              </table>
            </TableFrame>
            {pick.menu}
            {historyOf && <HistoryModal title={labelOf(historyOf)} query={`table=MachineDowntime&id=${historyOf.id}`} onClose={() => setHistoryOf(null)} />}
          </section>
        </>
      )}
    </div>
  );
}
