"use client";

import dynamic from "next/dynamic";
import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Ban, Copy, FileImage, History as HistoryIcon, Pencil, Plus, Undo2 } from "lucide-react";
import { Button, DataTable, EditCell, Empty, Notice, Segmented, SidePanel, type Column, type MenuEntry } from "hadi-ui";
import { DataPage } from "hadi-ui/templates";
import { reviewLog, saveLog } from "@/app/records/actions";
import type { Change } from "@/components/logChange";
import { downloadXlsx } from "@/components/downloadXlsx";
import { Dots } from "@/components/pages/Dots";
import { DrawnFirst } from "@/components/pages/DrawnFirst";
import { Lanes, type Lane } from "@/components/pages/Lanes";
import { useAddress } from "@/components/pages/useAddress";
import { attendanceHours } from "@/lib/domain/attendanceFigures";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { ownNote } from "@/lib/domain/paperWords";
import type { PageDay } from "@/lib/domain/pageDay";
import { lineParam, shopOf } from "@/lib/domain/lines";
import type { AttendanceFeed, photosFeed } from "@/lib/server/recordsPage";
import { attTypedOfPaste, blankAttTyped, type AttTyped } from "@/lib/tracking/logTyping";
import { ATT_FIGURES, attFixIssue, type AttEntry, type AttFix } from "@/lib/tracking/recordingLog";
import type { FixAsks } from "./AttendanceFix";
import { photoShort } from "./Photo";
import { PhotoPanel } from "./PhotoPanel";
import { DayTabs, RowsInside } from "@/components/pages/today/DayTabs";
import { rowsOf, useMarks } from "./useRecords";
import { RowKey, Ticked, usePastedRows, useRowWork, useTyped } from "./useRowWork";
import { LineFilter, Strip } from "@/components/pages/strip/Strip";
import { Choice } from "@/components/pages/strip/Choice";
import { useShown } from "@/components/pages/strip/useShown";
import { RowMark } from "../RowMark";

const ChangeDialog = dynamic(() => import("./ChangeForm").then((m) => m.ChangeDialog), { ssr: false });
const AttendanceFix = dynamic(() => import("./AttendanceFix").then((m) => m.AttendanceFix), { ssr: false });
const TypedAttendance = dynamic(() => import("./TypedAttendance").then((m) => m.TypedAttendance), { ssr: false });
const TypeShift = dynamic(() => import("./TypedAttendance").then((m) => m.TypeShift), { ssr: false });
const RowHistory = dynamic(() => import("./RowHistory").then((m) => m.RowHistory), { ssr: false });

export const ATT_HEAD: Record<(typeof ATT_FIGURES)[number], string> = { present: "Present", absent: "Absent", vacation: "Vacation", rental: "Rental", overtime: "Overtime", leadman: "Leadman" };
/** The people of a row, or of a department's rows, a dot each. */
const dotsOf = (n: (k: "present" | "absent" | "vacation") => number) => [{ n: n("present"), label: "Present", color: "var(--hd-success-fill)" }, { n: n("absent"), label: "Absent", color: "var(--hd-danger-fill)" }, { n: n("vacation"), label: "Vacation", color: "var(--hd-muted)", open: true }];
const moment = () => Date.now();

export const attFixOf = (a: AttEntry): AttFix => ({ present: a.present, absent: a.absent, vacation: a.vacation, rental: a.rental, overtime: a.overtime, leadman: a.leadman, note: a.note });
const whatOf = (a: AttEntry) => `${a.dept}, ${a.shift.toLowerCase()}`;

export interface FloorProps { d: PageDay; papers: boolean; shots: Awaited<ReturnType<typeof photosFeed>>; byPaper: Record<number, { att: number; stops: number }>; canFix: boolean }

/** Records, Attendance (#1287, ADR 0120): each paper's own attendance rows, a figure mended where it stands; the
 *  department's shift is their sum. Rows, or a whole shift, are typed here too, and a department that made nothing said. */
export function AttendanceView({ d, feed, papers, shots, byPaper, canFix, canRecord }: FloorProps & { feed: AttendanceFeed; canRecord: boolean }) {
  const router = useRouter(), { reviewed, mark, error: markError } = useMarks(shots.reviewed);
  const [lineRaw, setLine] = useAddress("lineOf"), line = lineParam(lineRaw) ?? "", [q, setQ] = useAddress("q"), [showRaw, setShow] = useAddress("show"), gone = showRaw === "voided", [typeRaw, setType] = useAddress("type");
  const typing = typeRaw === "day" || typeRaw === "night" ? (typeRaw === "day" ? "Day" as const : "Night" as const) : null;
  const [paper, setPaper] = useAddress("paper"), photo = Number(paper) || null, [whole, setWhole] = useState(false);
  const [at, setAt] = useState<number | null>(null), [typed, setTyped] = useTyped<AttTyped>(`att|${d.day}`), [change, setChange] = useState<Change | null>(null), [historyOf, setHistoryOf] = useState<AttEntry | null>(null);
  const [undo, setUndo] = useState<{ row: AttEntry; preset: AttFix } | null>(null), [fixing, setFixing] = useState<{ row: AttEntry; preset?: AttFix; asks?: FixAsks } | null>(null), settle = useRef<{ ok: () => void; no: () => void } | null>(null);

  const groups = feed.groups.filter((g) => !line || g.line === shopOf(line)), known = new Map(feed.groups.flatMap((g) => g.depts.map((x) => [x.trim().toLowerCase(), g.line] as const)));
  const needle = q.trim().toLowerCase(), hours = (a: AttEntry) => attendanceHours({ present: a.present ?? 0, overtime: a.overtime ?? 0 }, feed.hours.short, feed.hours.overtime).hours;
  const all = feed.rows.filter((a) => (d.shift === "full" || a.shift.toLowerCase() === d.shift) && (gone ? !!a.voided : !a.voided) && (!line || (known.get(a.dept.trim().toLowerCase()) ?? shopOf(line)) === shopOf(line))
    && (!needle || [a.dept, a.shift, a.note, a.source, a.by ?? ""].some((x) => x.toLowerCase().includes(needle))));
  const narrow = photo !== null && !whole && all.some((a) => a.recording === photo), rows = narrow ? all.filter((a) => a.recording === photo) : all;
  const paperName = (a: AttEntry) => (a.recording === null ? "" : photoShort(shots.photos[a.recording]?.files[0]?.name));
  // a figure just saved shows at once, until the page has been read again
  const [mine, setMine] = useState<{ on: AttendanceFeed; of: Record<string, number | null> }>({ on: feed, of: {} });
  const figure = (a: AttEntry, k: (typeof ATT_FIGURES)[number]) => { const x = mine.on === feed ? mine.of[`${a.id}|${k}`] : undefined; return x === undefined ? a[k] : x; };
  const canEdit = (a: AttEntry) => canFix && !a.voided;
  const open = (a: AttEntry) => { setAt(a.id); setWhole(false); setPaper(a.recording === null ? "" : String(a.recording)); };
  const voidRows = (rs: AttEntry[]) => { const live = rs.filter((a) => !a.voided); if (canFix && live.length) setChange({ kind: "void", ids: live.map((a) => a.id), what: live.length === 1 ? whatOf(live[0]) : rowsOf(live.length) }); };
  const add = useCallback((more: (from: number) => AttTyped[]) => setTyped((t) => [...t, ...more(Math.max(0, ...t.map((r) => r.key)) + 1)]), [setTyped]);
  const duplicate = (rs: AttEntry[]) => add((k) => rs.map((a, i) => blankAttTyped(k + i, { shift: a.shift, dept: a.dept })));
  /** A figure changed in its cell saves at once; when its photo was reviewed, or the row now looks recorded already, the
   *  question comes up first. */
  // one after another: a cell left with Tab starts its save while the one before is on its way, and reads what that one kept
  const kept = useRef(new Map<number, { fix: AttFix; at: number }>()), saving = useRef<Promise<unknown>>(Promise.resolve());
  const saveCell = (a: AttEntry, k: (typeof ATT_FIGURES)[number], v: number | null) => {
    const next = saving.current.then(() => saveOne(a, k, v));
    saving.current = next.catch(() => {});
    return next;
  };
  const saveOne = async (a: AttEntry, k: (typeof ATT_FIGURES)[number], v: number | null) => {
    const last = kept.current.get(a.id), was = last && moment() - last.at < 15_000 ? last.fix : attFixOf(a), seen: AttEntry = { ...a, ...was }, fix = { ...was, [k]: v }, issue = attFixIssue(fix);
    if (issue) throw new Error(issue[0].toUpperCase() + issue.slice(1));
    const edit = { kind: "att" as const, id: a.id, fix, was }, r = await reviewLog({ change: edit });
    if (!r.ok) { kept.current.delete(a.id); throw new Error(r.error); }
    if (r.data.flags.length || r.data.reviewed) return new Promise<void>((ok, no) => { settle.current = { ok, no: () => no(new Error("Not saved. Enter to be asked again, or Escape")) }; setFixing({ row: seen, preset: fix, asks: r.data }); });
    const s = await saveLog({ change: edit, at: r.data.at, reason: "" });
    if (!s.ok) { kept.current.delete(a.id); throw new Error(s.error); }
    kept.current.set(a.id, { fix, at: moment() });
    setMine((m) => ({ on: feed, of: { ...(m.on === feed ? m.of : {}), [`${a.id}|${k}`]: v } }));
    setUndo({ row: { ...a, ...fix }, preset: was });
    router.refresh();
  };
  const menu = (rs: AttEntry[]): MenuEntry[] => {
    const one = rs.length === 1 ? rs[0] : null, live = rs.filter((a) => !a.voided), out = rs.filter((a) => a.voided), items: MenuEntry[] = [];
    if (one?.recording != null) items.push({ label: "Show its photo", icon: <FileImage size={16} />, onSelect: () => open(one) });
    if (one && canEdit(one)) items.push({ label: "Fix", icon: <Pencil size={16} />, keys: "E", onSelect: () => setFixing({ row: one }) });
    if (canRecord) items.push({ label: one ? "Copy as a new row" : `Copy as ${rowsOf(rs.length)}`, icon: <Copy size={16} />, keys: "Ctrl+D", onSelect: () => duplicate(rs) });
    if (one) items.push({ label: "History", icon: <HistoryIcon size={16} />, onSelect: () => setHistoryOf(one) });
    if (canFix && live.length) items.push("line", { label: one ? "Void" : `Void ${rowsOf(live.length)}`, icon: <Ban size={16} />, danger: true, keys: "Delete", onSelect: () => voidRows(live) });
    if (canFix && out.length) items.push({ label: one ? "Put back" : `Put back ${rowsOf(out.length)}`, icon: <Undo2 size={16} />, onSelect: () => setChange({ kind: "restore", ids: out.map((a) => a.id), what: one ? whatOf(one) : rowsOf(out.length) }) });
    return items;
  };
  const { wrap, ticked, opens } = useRowWork(rows, { current: at, onOpen: open, onEdit: (a) => { if (canEdit(a)) setFixing({ row: a }); }, onVoid: voidRows, onUndo: undo ? () => { setFixing(undo); setUndo(null); } : undefined, onDuplicate: canRecord ? duplicate : undefined, menu });
  // rows copied in Excel and pasted anywhere outside a field are added to be saved
  usePastedRows(canRecord, (text) => add((k) => attTypedOfPaste(text, k)));

  const beside = photo !== null;
  const columns: Column<AttEntry>[] = [
    { id: "dept", header: "Department", value: (a) => a.dept, width: 200, pinned: true, cell: (a) => <span className="new-two"><b>{a.dept}</b><RowKey id={a.id} />{a.recording !== null && a.recording === photo && <RowMark is="photo" />}{a.id === at && <RowMark is="current" />}{a.voided && <RowMark is="voided" />}{paperName(a) && <span className="hd-muted">{paperName(a)}</span>}</span> },
    { id: "shift", header: "Shift", value: (a) => a.shift, width: 75 },
    { id: "who", header: "Who came", value: (a) => a.present ?? 0, width: 190, sortable: false, filterable: false, hidden: beside, cell: (a) => <Dots of={dotsOf((k) => a[k] ?? 0)} /> },
    ...ATT_FIGURES.map((k): Column<AttEntry> => ({ id: k, header: ATT_HEAD[k], value: (a) => figure(a, k), kind: "number", width: 100, total: "sum", hidden: beside && k !== "present" && k !== "absent" && k !== "overtime",
      cell: (a) => <EditCell label={`${ATT_HEAD[k]} of ${whatOf(a)}`} value={figure(a, k)} kind="number" disabled={!canEdit(a)} onSave={(v) => saveCell(a, k, v as number | null)} /> })),
    { id: "hours", header: "Man-hours", value: (a) => Math.round(hours(a) * 10) / 10, kind: "number", width: 115, total: "sum" },
    { id: "note", header: "Note", value: (a) => (a.voided ? [`Voided${a.voided.by ? ` by ${a.voided.by}` : ""}`, a.voided.reason].filter(Boolean).join(": ") : ownNote(a.note) || (a.recording === null ? "Typed, no paper" : null)), width: 195, hidden: beside },
  ];
  const set = photo === null ? undefined : shots.photos[photo], current = rows.find((a) => a.id === at), order = [...new Set(feed.rows.map((a) => a.recording).filter((x): x is number => x !== null))];
  const reset = () => { setLine(""); setQ(""); setShow(""); };
  const { onShown, shown } = useShown(rows, (a) => String(a.id)), excel = (shown: AttEntry[]) => downloadXlsx(shown.map((a) => ({ Shift: a.shift, Department: a.dept, ...Object.fromEntries(ATT_FIGURES.map((k) => [ATT_HEAD[k], a[k]])), "Man-hours": Math.round(hours(a) * 10) / 10, Note: a.note })), `Attendance ${d.day}`, "Attendance");
  // who came, a department a card: its papers of a shift are one figure
  const sum = (as: AttEntry[], k: (typeof ATT_FIGURES)[number]) => as.reduce((n, a) => n + (figure(a, k) ?? 0), 0);
  const lanes: Lane[] = [...Map.groupBy(all, (a) => a.shift)].sort((a, b) => a[0].localeCompare(b[0])).map(([shift, of]) => ({ key: shift, title: `${shift} shift`, n: sum(of, "present"), says: `came, ${formatFigure(sum(of, "absent"))} absent, ${formatFigure(Math.round(of.reduce((n, a) => n + hours(a), 0)))} man-hours`,
    cards: [...Map.groupBy(of, (a) => a.dept)].map(([dept, as]) => ({ dept, as, came: sum(as, "present"), absent: sum(as, "absent"), over: sum(as, "overtime"), away: sum(as, "vacation") })).sort((a, b) => b.came - a.came).map(({ dept, as, came, absent, over, away }) => ({
      key: dept, bom: dept, n: came, word: "came", tone: absent > 0 ? "bad" as const : "ok" as const, press: () => open(as.find((a) => a.recording !== null) ?? as[0]), on: as.some((a) => a.id === at), drawn: <Dots of={dotsOf((k) => sum(as, k))} />,
      says: [absent ? `${formatFigure(absent)} absent` : "None absent", away ? `${formatFigure(away)} on vacation` : "", over ? `${formatFigure(over)} on overtime` : ""].filter(Boolean).join(", ") })) }));
  const canType = feed.typable.length > 0 && !!feed.typed;
  return (
    <>
      <DataPage
        title="Attendance"
        strip={<>
          <Strip label="Attendance" views={<DayTabs here="attendance" records={papers} floor />} sub={<RowsInside here="attendance" records={papers} floor />} line={<LineFilter value={line} onPick={setLine} />} shift={d.shift}
            filters={<Choice label="Which rows" all="Rows that count" value={gone ? "voided" : ""} onChange={setShow} options={[{ value: "voided", label: "Voided" }]} />}
            find={{ label: "Search in these rows", placeholder: "Filter rows", value: q, onChange: setQ }} on={[line, needle, gone].filter(Boolean).length} onClear={reset}
            actions={<>{canRecord && <Button icon={<Plus size={16} aria-hidden />} onClick={() => add((k) => [blankAttTyped(k, { shift: d.shift === "night" ? "Night" : d.shift === "day" ? "Day" : "" })])}>Type a row</Button>}{canType && <Button variant="main" onClick={() => setType(d.shift === "night" ? "night" : "day")}>Type a whole shift</Button>}</>}
            excel={{ run: () => excel(shown()), off: !rows.length }} />
          {feed.error && <div className="new-says"><Notice tone="danger">{feed.error}</Notice></div>}
          {markError && <div className="new-says"><Notice tone="danger">{markError}</Notice></div>}
        </>}
        table={<DrawnFirst name="records.attendance" plain={typed.length > 0 || !rows.length} question={`Who came on ${formatDayShort(d.day)}?`} drawing={<Lanes label="Who came, by shift" lanes={lanes} few={12} />} table={<div className="new-typing">
          {wrap(<DataTable onShown={onShown} fill={!typed.length} full phone="cards" onOpen={opens} pageSize={typed.length ? 25 : undefined} name="records-attendance" label="Attendance rows" noun={{ one: "row", other: "rows" }} columns={columns} rows={rows} rowKey={(a) => String(a.id)} openKey={at === null ? null : String(at)}
            bulk={canFix || canRecord ? (picked, clear) => <><Ticked rows={picked} into={ticked} /><span>{formatFigure(picked.reduce((n, a) => n + (a.present ?? 0), 0))} present, {formatFigure(Math.round(picked.reduce((n, a) => n + hours(a), 0) * 10) / 10)} man-hours</span>{menu(picked).filter((m) => m !== "line").map((m) => <Button key={m.label} variant={m.danger ? "danger" : undefined} icon={m.icon} onClick={() => { m.onSelect(); clear(); }}>{m.label}</Button>)}</> : undefined}
            empty={<Empty title={gone ? "No row was voided" : feed.rows.length ? "No row matches" : "No attendance is recorded on this day"} action={line || needle || gone ? <Button onClick={reset}>Clear the filters</Button> : undefined}>{feed.rows.length ? "Another choice has some." : "It shows once the papers are recorded, or typed here."}</Empty>}
            note={<>{narrow ? <>This photo&apos;s rows. <button type="button" className="new-link" onClick={() => setWhole(true)}>Show all {formatFigure(all.length)}</button> </> : null}Man-hours: present × {feed.hours.short} h + overtime × {feed.hours.overtime} h. A department&apos;s shift is the sum of its rows. Press a figure to change it.</>} />)}
          {typed.length > 0 && <TypedAttendance rows={typed} set={setTyped} day={d.day} depts={groups.flatMap((g) => g.depts)} into={set ? photo : null} onSaved={() => { setTyped([]); router.refresh(); }} />}
        </div>} />}
        panel={historyOf ? <SidePanel panelKey={`h${historyOf.id}`} title={`History of ${whatOf(historyOf)}`} sub={formatDayShort(historyOf.day)} onClose={() => setHistoryOf(null)}><RowHistory query={`table=TrackRow&id=${historyOf.id}`} label={whatOf(historyOf)} onRestored={() => router.refresh()} /></SidePanel>
          : set && photo !== null ? <PhotoPanel id={photo} set={set} band={current?.recording === photo ? current.place ?? null : null} order={order} reviewed={reviewed} canFix={canFix} onMark={mark} more={byPaper[photo] && { att: 0, stops: byPaper[photo].stops }} onOpen={(id) => { setAt(null); setWhole(false); setPaper(String(id)); }} onClose={() => setPaper("")} /> : undefined}
      />
      {fixing && <AttendanceFix {...fixing} onClose={() => { setFixing(null); settle.current?.no(); settle.current = null; }} onDone={(fix) => { settle.current?.ok(); settle.current = null; kept.current.set(fixing.row.id, { fix, at: moment() }); if (!fixing.preset) setUndo(null); router.refresh(); }} />}
      {change && <ChangeDialog change={change} reviewed={feed.rows.filter((a) => "ids" in change && change.ids.includes(a.id)).map((a) => (a.recording === null ? undefined : reviewed[a.recording])).find(Boolean)} onClose={() => setChange(null)} onDone={() => router.refresh()} />}
      {typing && canType && <TypeShift key={`${d.day}|${typing}`} feed={feed} groups={groups} day={d.day} shift={typing} onShift={(s) => setType(s)} onClose={() => setType("")} onSaved={() => router.refresh()} />}
    </>
  );
}

/** Day or night, as every form of a shift asks it. */
export const ShiftPick = ({ value, onChange }: { value: "Day" | "Night"; onChange: (s: "day" | "night") => void }) => (
  <Segmented label="Shift" value={value.toLowerCase()} onChange={(v) => onChange(v as "day" | "night")} options={[{ value: "day", label: "Day" }, { value: "night", label: "Night" }]} />
);
