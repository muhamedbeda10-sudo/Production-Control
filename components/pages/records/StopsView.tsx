"use client";

import dynamic from "next/dynamic";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, FileImage, History as HistoryIcon, Pencil, Plus, Trash2 } from "lucide-react";
import { Button, Chart, CountFilter, DataTable, Empty, Notice, SidePanel, Status, useConfirm, type Column, type MenuEntry } from "hadi-ui";
import { DataPage } from "hadi-ui/templates";
import { deleteDowntime } from "@/app/records/downtimeActions";
import { downloadXlsx } from "@/components/downloadXlsx";
import { PartSign, workDrawing } from "@/components/pages/PartSign";
import { useAddress, useGo } from "@/components/pages/useAddress";
import { downtimeLabel, stopDurationLabel } from "@/lib/domain/downtime";
import { liveStopHours } from "@/lib/domain/downtimePeriods";
import { formatDayShort } from "@/lib/domain/format";
import { lineParam, shopOf } from "@/lib/domain/lines";
import { isRosterDept, ROSTER_DEPT_LINE, rosterDeptName, WORK_CENTRE_LABEL, type RosterDept } from "@/lib/domain/shifts";
import type { DowntimeDay, DowntimeRowDTO } from "@/lib/server/downtime";
import { stopBars } from "@/lib/tracking/stopBars";
import type { FloorProps } from "./AttendanceView";
import { PhotoPanel } from "./PhotoPanel";
import { DayTabs, RowsInside } from "@/components/pages/today/DayTabs";
import { useMarks } from "./useRecords";
import { RowKey, Ticked, useRowWork } from "./useRowWork";
import { LineFilter, Strip } from "@/components/pages/strip/Strip";
import { Choice } from "@/components/pages/strip/Choice";
import { useShown } from "@/components/pages/strip/useShown";
import { RowMark } from "../RowMark";

const RowHistory = dynamic(() => import("./RowHistory").then((m) => m.RowHistory), { ssr: false });
const StopForm = dynamic(() => import("./StopForm").then((m) => m.StopForm), { ssr: false });

const NONE = "–";
type Row = DowntimeRowDTO & { dayHours: number };
const whereOf = (r: DowntimeRowDTO) => (r.centre ? WORK_CENTRE_LABEL[r.centre] : rosterDeptName(r.dept));
export const stopWords = (r: DowntimeRowDTO) => `${r.machineName}, ${stopDurationLabel(r.hours)}, ${downtimeLabel(r.reasonCode, r.reason)}`;

/** Records, Stops (#1287, R018): the machines that stood in the day, the week or the month up to it, how long and why. A
 *  stop still open has its answer in its row. */
export function StopsView({ d, data, span, papers, shots, byPaper, canFix, editable }: FloorProps & { data: DowntimeDay; /** how many days up to the day on screen */ span: 1 | 7 | 30; editable: RosterDept[] }) {
  const router = useRouter(), go = useGo(), { reviewed, mark, error: markError } = useMarks(shots.reviewed), [confirm, dialog] = useConfirm(), [, start] = useTransition();
  const [lineRaw, setLine] = useAddress("lineOf"), line = lineParam(lineRaw) ?? "", [q, setQ] = useAddress("q"), [why, setWhy] = useAddress("why"), [paper, setPaper] = useAddress("paper"), photo = Number(paper) || null, [whole, setWhole] = useState(false);
  const [at, setAt] = useState<number | null>(null), [form, setForm] = useState<{ row: DowntimeRowDTO | null; resolve?: boolean } | null>(null), [historyOf, setHistoryOf] = useState<DowntimeRowDTO | null>(null), [error, setError] = useState("");
  // an open stop's hours go on while the page is open
  const [now, setNow] = useState(() => new Date(data.asOf ?? 0));
  const anyOpen = data.rows.some((r) => r.isOpen);
  useEffect(() => { if (!anyOpen) return; const t = window.setInterval(() => setNow(new Date()), 30000); return () => window.clearInterval(t); }, [anyOpen]);

  const canEdit = (r: DowntimeRowDTO) => isRosterDept(r.dept) && editable.includes(r.dept), needle = q.trim().toLowerCase();
  const seen = data.rows.filter((r) => (d.shift === "full" || !r.shift || r.shift.toLowerCase() === d.shift) && (!line || !isRosterDept(r.dept) || ROSTER_DEPT_LINE[r.dept] === shopOf(line)))
    .map((r) => { const live = liveStopHours(r, d.day, now); return { ...r, hours: live.hours, dayHours: span === 1 ? live.dayHours : r.dayHours ?? 0 } as Row; });
  // a machine's whole name (a press on its bar) is that machine alone: one name may stand inside another's
  const named = seen.some((r) => r.machineName.toLowerCase() === needle), ofWhy = (r: Row) => !why || (why === "open" ? r.isOpen : r.reasonCode === why);
  const mine = seen.filter((r) => !needle || (named ? r.machineName.toLowerCase() === needle : [r.machineName, r.machineCode ?? "", whereOf(r), downtimeLabel(r.reasonCode, r.reason), r.reason ?? "", r.recordedBy ?? "", r.startTime ?? "", r.endTime ?? ""].some((x) => x.toLowerCase().includes(needle))));
  const all = mine.filter(ofWhy);
  const narrow = photo !== null && !whole && all.some((r) => r.recording === photo), rows = narrow ? all.filter((r) => r.recording === photo) : all;
  const reasons = [...mine.reduce((m, r) => m.set(r.reasonCode ?? "none", (m.get(r.reasonCode ?? "none") ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]);
  const bars = narrow ? null : stopBars((named ? seen.filter(ofWhy) : all).map((r) => ({ machine: r.machineName, reason: r.reasonCode, hours: r.dayHours })), data.rows.map((r) => r.reasonCode));
  const open = (r: Row) => { setAt(r.id); setWhole(false); setPaper(r.recording == null ? "" : String(r.recording)); };
  const edit = (r: DowntimeRowDTO, resolve = false) => { if (canEdit(r)) setForm({ row: r, resolve }); };
  const remove = async (rs: Row[]) => {
    const can = rs.filter(canEdit);
    if (!can.length || !(await confirm({ title: can.length === 1 ? "Delete this stop?" : `Delete ${can.length} stops?`, body: `${can.map(stopWords).join(". ")}. Their hours leave the loss counts; the history keeps them and can put them back.`, confirm: "Delete", danger: true }))) return;
    start(async () => {
      for (const r of can) {
        const fd = new FormData(); fd.set("id", String(r.id));
        const res = await deleteDowntime(fd).catch(() => ({ ok: false as const, error: "Not deleted: check your connection and try again." }));
        if (!res.ok) { setError(res.error); break; }
        setError("");
      }
      router.refresh();
    });
  };
  const menu = (rs: Row[]): MenuEntry[] => {
    const one = rs.length === 1 ? rs[0] : null, can = rs.filter(canEdit), out: MenuEntry[] = [];
    if (one?.recording) out.push({ label: "Show its photo", icon: <FileImage size={16} />, onSelect: () => open(one) });
    if (one && canEdit(one) && one.isOpen) out.push({ label: "It runs again", icon: <CheckCircle2 size={16} />, onSelect: () => edit(one, true) });
    if (one && canEdit(one)) out.push({ label: "Fix", icon: <Pencil size={16} />, keys: "E", onSelect: () => edit(one) });
    if (one) out.push({ label: "History", icon: <HistoryIcon size={16} />, onSelect: () => setHistoryOf(one) });
    if (can.length) out.push("line", { label: can.length === 1 ? "Delete" : `Delete ${can.length} stops`, icon: <Trash2 size={16} />, danger: true, keys: "Delete", onSelect: () => void remove(can) });
    return out;
  };
  const { wrap, ticked, opens } = useRowWork(rows, { current: at, onOpen: open, onEdit: (r) => edit(r), onVoid: (rs) => void remove(rs), menu });
  const beside = photo !== null, dayOf = (r: DowntimeRowDTO) => r.dateISO ?? d.day;
  const longest = Math.max(1, ...rows.map((r) => r.hours));
  const columns: Column<Row>[] = [
    { id: "machine", header: "Machine", value: (r) => r.machineName, width: 190, pinned: true, cell: (r) => { const sign = workDrawing(r.machineName, whereOf(r)); return <span className="sign-two">{sign && <PartSign of={sign} size={28} />}<span className="new-two"><b>{r.machineName}</b><RowKey id={r.id} />{r.recording != null && r.recording === photo && <RowMark is="photo" />}{r.id === at && <RowMark is="current" />}<span className="hd-muted">{whereOf(r)}{r.machineId === null && <> <Status tone="warning">Not on the list</Status></>}</span></span></span>; } },
    { id: "day", header: "Day", value: dayOf, kind: "date", width: 85, hidden: span === 1 && data.rows.every((r) => dayOf(r) === d.day), cell: (r) => formatDayShort(dayOf(r)) },
    { id: "shift", header: "Shift", value: (r) => r.shift ?? null, width: 75 },
    { id: "start", header: "From", value: (r) => r.startTime ?? null, width: 110, cell: (r) => r.startTime ?? <span className="hd-muted">No clock time</span> },
    { id: "end", header: "To", value: (r) => (r.isOpen ? "Still stopped" : r.endTime ?? null), width: 190, cell: (r) => (r.isOpen ? <span className="new-answers"><Status tone="warning">Still stopped</Status>{canEdit(r) && <Button onClick={() => edit(r, true)}>It runs again</Button>}</span> : r.endTime ? <>{r.endTime}{r.endDateISO && r.endDateISO !== dayOf(r) && <span className="hd-muted"> {formatDayShort(r.endDateISO)}</span>}</> : NONE) },
    { id: "hours", header: "Hours", value: (r) => Math.round(r.hours * 100) / 100, kind: "number", width: 150, cell: (r) => <span className="long-bar" data-tone="warning"><i aria-hidden style={{ inlineSize: `${Math.max(3, (r.hours / longest) * 44)}px` }} /><b>{stopDurationLabel(r.hours)}</b></span> },
    { id: "within", header: span === 1 ? "On this day" : `In these ${span} days`, value: (r) => Math.round(r.dayHours * 100) / 100, kind: "number", width: 120, total: (rs) => stopDurationLabel(rs.reduce((n, r) => n + r.dayHours, 0)), cell: (r) => stopDurationLabel(r.dayHours) },
    { id: "why", header: "Why", value: (r) => downtimeLabel(r.reasonCode, r.reason), width: 230, cell: (r) => <span className="new-two"><span>{downtimeLabel(r.reasonCode, r.reason)}</span>{r.reasonCode && r.reason && <span className="hd-muted" dir="auto">{r.reason}</span>}</span> },
    { id: "by", header: "Recorded by", value: (r) => r.recordedBy ?? null, width: 130, hidden: beside },
  ];
  const set = photo === null ? undefined : shots.photos[photo], order = [...new Set(data.rows.map((r) => r.recording ?? null).filter((x): x is number => x !== null))];
  const reset = () => { setLine(""); setQ(""); setWhy(""); };
  const { onShown, shown } = useShown(rows, (r) => String(r.id)), excel = (shown: Row[]) => downloadXlsx(shown.map((r) => ({ Day: dayOf(r), Shift: r.shift ?? "", Machine: r.machineName, Centre: whereOf(r), From: r.startTime ?? "", To: r.isOpen ? "Still stopped" : r.endTime ?? "", Hours: Math.round(r.hours * 100) / 100, Why: downtimeLabel(r.reasonCode, r.reason), Note: r.reason ?? "", "Recorded by": r.recordedBy ?? "" })), `Machine stops ${d.day}`, "Stops");
  const words = span === 1 ? "on this day" : `in these ${span} days`;
  return (
    <>
      {dialog}
      <DataPage
        title="Machine stops"
        strip={<>
          <Strip label="Machine stops" views={<DayTabs here="stops" records={papers} floor />} sub={<RowsInside here="stops" records={papers} floor />} line={<LineFilter value={line} onPick={setLine} />} shift={d.shift}
            filters={<>
              <Choice label="Days" all="This day" value={span === 1 ? "" : String(span)} onChange={(v) => go({ span: v })} options={[{ value: "7", label: "7 days" }, { value: "30", label: "30 days" }]} />
            </>}
            find={{ label: "Search in these stops", placeholder: "Filter these stops", value: q, onChange: setQ }}
            on={[line, needle, why, span > 1].filter(Boolean).length} onClear={reset} drops={["span"]}
            actions={editable.length > 0 && <Button variant="main" icon={<Plus size={16} aria-hidden />} onClick={() => setForm({ row: null })}>Record a stop</Button>}
            excel={{ run: () => excel(shown()), off: !rows.length }} />
          {bars && photo === null && <div className="new-stop-bars"><Chart title={bars.title} kind="stacked" names unit="hours" height={190} labels={bars.machines} series={bars.causes}
            note={`Hours stopped ${span === 1 ? "on this day" : `in these ${span} days`}, ${bars.others ? "the machines that stood longest" : "a bar a machine"}. Press a bar for its stops${named ? ", again for all" : ""}`} onOpen={(m, _, i) => { if (!bars.others || i < bars.machines.length - 1) setQ(m.toLowerCase() === needle ? "" : m); }} /></div>}
          {(error || markError) && <div className="new-says"><Notice tone="danger">{error || markError}</Notice></div>}
        </>}
        table={wrap(<DataTable fill full phone="cards" onOpen={opens} onShown={onShown}
          toolbar={mine.length > 1 && <CountFilter label="Why they stopped" value={why ? [why] : []} onChange={(v) => setWhy(v.find((x) => x !== why) ?? "")} options={[...(mine.some((r) => r.isOpen) ? [{ value: "open", label: "Still stopped", count: mine.filter((r) => r.isOpen).length }] : []), ...reasons.filter(([k]) => k !== "none").map(([k, n]) => ({ value: k, label: downtimeLabel(k), count: n }))]} />}
          name="records-stops" label="Machine stops" noun={{ one: "stop", other: "stops" }} columns={columns} rows={rows} rowKey={(r) => String(r.id)} openKey={at === null ? null : String(at)} rowTone={(r) => (r.isOpen ? "warning" : undefined)}
          /* a deletion asks first: Cancel keeps the ticks, and the rows deleted take theirs along */
          bulk={editable.length ? (picked, clear) => <><Ticked rows={picked} into={ticked} /><span>{stopDurationLabel(picked.reduce((n, r) => n + r.hours, 0))} in all</span>{menu(picked).filter((m) => m !== "line").map((m) => <Button key={m.label} variant={m.danger ? "danger" : undefined} icon={m.icon} onClick={() => { m.onSelect(); if (!m.danger) clear(); }}>{m.label}</Button>)}</> : undefined}
          empty={<Empty title={mine.length || !data.rows.length ? `No machine stopped ${words}` : "No stop matches"} action={line || needle || why ? <Button onClick={reset}>Clear the filters</Button> : span === 1 ? <Button onClick={() => go({ span: "7" })}>See 7 days</Button> : undefined}>{data.rows.length ? "Another choice has some." : "A stop shows once its paper is recorded, or recorded here."}</Empty>}
          note={narrow ? <>This photo&apos;s stops. <button type="button" className="new-link" onClick={() => setWhole(true)}>Show all {all.length}</button></> : <span className="new-wide-only">Press a stop for its photo, twice to fix it; the right button has the rest.</span>} />)}
        panel={historyOf ? <SidePanel panelKey={`h${historyOf.id}`} title={`History of ${historyOf.machineName}`} sub={formatDayShort(historyOf.dateISO ?? d.day)} onClose={() => setHistoryOf(null)}><RowHistory query={`table=MachineDowntime&id=${historyOf.id}`} label={stopWords(historyOf)} onRestored={() => router.refresh()} /></SidePanel>
          : set && photo !== null ? <PhotoPanel id={photo} set={set} band={null} order={order} reviewed={reviewed} canFix={canFix} onMark={mark} more={byPaper[photo] && { att: byPaper[photo].att, stops: 0 }} onOpen={(id) => { setAt(null); setWhole(false); setPaper(String(id)); }} onClose={() => setPaper("")} /> : undefined}
      />
      {form && <StopForm {...form} day={d.day} machines={data.machines.filter((m) => isRosterDept(m.dept) && editable.includes(m.dept))} depts={editable} paper={set ? photo : null} onClose={() => setForm(null)} onSaved={() => { setForm(null); router.refresh(); }} />}
    </>
  );
}
