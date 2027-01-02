"use client";

import dynamic from "next/dynamic";
import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Ban, Check, CheckCheck, Copy, ExternalLink, FileImage, History as HistoryIcon, Pencil, Plus, Undo2 } from "lucide-react";
import { Sums, Badge, Button, CountFilter, DataTable, DateRange, EditCell, Empty, Link, Notice, SidePanel, Status, useConfirm, useToast, type Column, type MenuEntry, type RingOf } from "hadi-ui";
import { DataPage } from "hadi-ui/templates";
import { fixOf, type Change } from "@/components/logChange";
import { downloadXlsx } from "@/components/downloadXlsx";
import { openLook } from "@/components/pages/panel/lookStore";
import { rowSays } from "@/lib/tracking/rowFilter";
import { useRowRing } from "@/components/pages/rowRing";
import { NamedPart } from "@/components/pages/PartSign";
import { useAddress, useGo } from "@/components/pages/useAddress";
import { usePrinting } from "@/components/pages/usePrinting";
import { componentName, componentWords } from "@/lib/domain/componentName";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { lineParam, type ProductLine } from "@/lib/domain/lines";
import { partsMapHref, rowMapHref, traceHref } from "@/lib/domain/links";
import { ownNote } from "@/lib/domain/paperWords";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import { deptLabel, missingCells, paperKey, paperOfKey } from "@/lib/domain/paperCells";
import { stepPaper } from "@/lib/domain/rowPick";
import type { RecordsFeed } from "@/lib/server/recordsPage";
import { countedOf, lookKindOf, missingPartOf, nextToReview, oneMapOf, openReasons, reviewCounts, rightFor, rightMark, whyWords } from "@/lib/tracking/logReview";
import { blankTyped, typedFrom, typedOfPaste, type TypedRow } from "@/lib/tracking/logTyping";
import { recordedPieces } from "@/lib/domain/rules/partNumbers";
import type { LogEntry, LogFix } from "@/lib/tracking/recordingLog";
import { WENT_LABEL } from "@/lib/tracking/rowPlaces";
import type { Band } from "./Photo";
import { useViewHref } from "./RecordsViews";
import { DayTabs, RowsInside } from "@/components/pages/today/DayTabs";
import { isExtra, rowsOf, undoOf, useRecords, whatOf } from "./useRecords";
import { RowKey, Ticked, usePastedRows, useRowWork, useTyped } from "./useRowWork";
import { LineFilter, Strip } from "@/components/pages/strip/Strip";
import { RowsOrTree } from "@/components/pages/tree/RowsOrTree";
import { Choice } from "@/components/pages/strip/Choice";
import { Choices, useChoices } from "@/components/pages/strip/Choices";
import { useShown } from "@/components/pages/strip/useShown";
import { RowMark } from "../RowMark";

// Records, To look at and All rows (#1287, ADR 0130, ADR 0134): the rows the papers wrote, worked as in Excel (#931,
// #941) beside their photo. To look at holds the rows with a reason, grouped by the machine and shift whose paper they
// are on, each with its answer; the photo stands on the asked row. A row is never deleted: it is voided.

const ChangeDialog = dynamic(() => import("./ChangeForm").then((m) => m.ChangeDialog), { ssr: false });
const FixBeside = dynamic(() => import("./ChangeForm").then((m) => m.FixBeside), { ssr: false });
const TypedRows = dynamic(() => import("./TypedRows").then((m) => m.TypedRows), { ssr: false });
const AddToMap = dynamic(() => import("@/components/pages/setup/MapChange").then((m) => m.AddToMap), { ssr: false });
const PhotoPanel = dynamic(() => import("./PhotoPanel").then((m) => m.PhotoPanel), { ssr: false });
const RowHistory = dynamic(() => import("./RowHistory").then((m) => m.RowHistory), { ssr: false });

const NONE = "–";
const SHOWS = { live: "Rows that count", unreviewed: "Photo not reviewed", fixed: "Fixed here", voided: "Voided", extra: "Extra work" } as const;
type Show = keyof typeof SHOWS;
const whyOf = (e: LogEntry) => (e.review ?? []).map((w) => componentWords(whyWords(w))).join(". ");
/** The same in one line for the list: how many units are more than the orders need. */
const shortWhy = (e: LogEntry) => (e.review ?? []).map((w) => { const over = /^More than the plan needs: ([\d,]+)/.exec(w); return over ? `${over[1]} more than the orders need` : componentWords(whyWords(w)); }).join(". ");
/** What the engine says after the order it placed a row on: "5 units". */
const placedRest = (e: LogEntry) => (e.placedMo && e.placed.startsWith(e.placedMo) ? e.placed.slice(e.placedMo.length).replace(/^[\s·×]+/, "") : "");
/** The machine and shift whose paper a row is on. */
const groupOf = (e: LogEntry) => `${e.machine || (e.dept ? deptLabel(e.dept) : "No machine")}~${e.shift}`;

export interface RowsViewProps { d: PageDay; feed: RecordsFeed; view: "look" | "rows"; canFix: boolean; canRecord: boolean; canAccept: boolean; floor: boolean; /** The lines whose parts maps this person may change. */ mapLines: readonly ProductLine[] }

export function RowsView({ d, feed, view, canFix, canRecord, canAccept, floor, mapLines }: RowsViewProps) {
  const looking = view === "look", router = useRouter(), go = useGo(), href = useViewHref(), r = useRecords(feed, d), { printing, print } = usePrinting();
  const [lineRaw, setLine] = useAddress("lineOf"), line = lineParam(lineRaw) ?? "";
  const [q, setQ] = useAddress("q"), [why, setWhy] = useAddress("why"), [cell, setCell] = useAddress("cell"), [group, setGroup] = useAddress("on");
  const [showRaw, setShow] = useAddress("show"), [kind, setKind] = useAddress("kind"), show: Show = showRaw in SHOWS ? (showRaw as Show) : kind === "extra" ? "extra" : "live";
  const [paper, setPaper] = useAddress("paper"), photo = Number(paper) || null;
  const [whole, setWhole] = useState(false), [rowRaw, setRow] = useAddress("row"), at = Number(rowRaw) || null, setAt = (id: number | null) => setRow(id === null ? "" : String(id));
  const [change, setChange] = useState<Change | null>(null), [fixing, setFixing] = useState<Extract<Change, { kind: "fix" }> | null>(null);
  const [historyOf, setHistoryOf] = useState<LogEntry | null>(null), [mapRow, setMapRow] = useState<LogEntry | null>(null), [last, setLast] = useState<Change | null>(null), [typed, setTyped] = useTyped<TypedRow>(`rows|${feed.from}`);
  const typing = useRef(false), toast = useToast(), [confirm, dialog] = useConfirm();
  const isPeriod = feed.from !== feed.to, canType = canRecord && !isPeriod;

  /** Another row or photo asks first when a fix is typed and not saved. */
  const leave = async (then: () => void) => {
    if (typing.current && !(await confirm({ title: "Leave the fix typed here?", body: "It is not saved.", confirm: "Leave it", danger: true }))) return;
    setFixing(null); then();
  };

  const chosen = paperOfKey(cell), needle = q.trim(), pieces = feed.counted;
  const lineRows = useMemo(() => r.rows.filter((e) => !line || e.line === line), [r.rows, line]);
  const toLook = lineRows.filter(r.needsLook), looks = reviewCounts(toLook), oneMap = oneMapOf(toLook.filter((e) => e.line === "TR"));
  const asked = toLook.filter((e) => !why || lookKindOf(e) === why);
  const groups = [...asked.reduce((m, e) => m.set(groupOf(e), (m.get(groupOf(e)) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]);
  const inGroup = groups.some(([g]) => g === group) ? group : "";
  const kept = (e: LogEntry) => (show === "voided" ? !!e.voided : !e.voided) && (show !== "fixed" || e.changed) && (show !== "extra" || isExtra(e)) && (show !== "unreviewed" || (e.recording !== null && !r.reviewed[e.recording]));
  const stageNames = [...new Set(lineRows.map((e) => e.stage).filter(Boolean))].sort(), [stages, setStages] = useChoices("stage", stageNames);
  const all = looking ? asked.filter((e) => !inGroup || groupOf(e) === inGroup).sort((a, b) => groups.findIndex(([g]) => g === groupOf(a)) - groups.findIndex(([g]) => g === groupOf(b)))
    : lineRows.filter((e) => kept(e) && (!stages.length || stages.includes(e.stage)) && (!chosen || (e.dept === chosen.dept && e.shift === chosen.shift)) && (!pieces || pieces[e.id] !== undefined) && rowSays(e, q));
  // beside its photo the list holds that photo's rows; one press gives the others back
  const narrow = !looking && photo !== null && !whole && all.some((e) => e.recording === photo), rows = narrow ? all.filter((e) => e.recording === photo) : all;
  const byId = new Map(r.rows.map((e) => [e.id, e])), current = at === null ? undefined : byId.get(at);
  const band: Band = current && current.recording === photo ? current.place ?? null : null;

  const openPhoto = (id: number | null, row: number | null = null) => { setAt(row); setWhole(false); setPaper(id === null ? "" : String(id)); };
  const openRow = (e: LogEntry) => { if (fixing && fixing.row.id !== e.id) void leave(() => openPhoto(e.recording, e.id)); else openPhoto(e.recording, e.id); };
  const canEdit = (e: LogEntry) => canFix && !isExtra(e) && !e.voided;
  const edit = (e: LogEntry) => { if (canEdit(e) && fixing?.row.id !== e.id) void leave(() => { openPhoto(e.recording, e.id); setFixing({ kind: "fix", row: e }); }); };
  const voidRows = (rs: LogEntry[]) => { const live = rs.filter((x) => !x.voided); if (canFix && live.length) setChange({ kind: "void", ids: live.map((x) => x.id), what: live.length === 1 ? whatOf(live[0]) : rowsOf(live.length) }); };
  const askKind = (rs: LogEntry[]) => setChange({ kind: "extra", rows: rs.map((x) => ({ id: x.id, kind: x.extra ?? "" })), what: rs.length === 1 ? whatOf(rs[0]) : rowsOf(rs.length) });
  const duplicate = (rs: LogEntry[]) => setTyped((t) => { const k = Math.max(0, ...t.map((x) => x.key)) + 1; return [...t, ...rs.map((e, i) => typedFrom(e, k + i, feed.from))]; });
  const done = (c: Change) => { setLast(c); if (c.kind === "fix") setFixing((f) => (f?.row.id === c.row.id ? null : f)); void r.afterChange(c); };
  const undo = last ? undoOf(last) : null;
  /** What the change needs when its photo was reviewed. */
  const lockOf = (c: Change) => { const ids = c.kind === "fix" ? [c.row.id] : c.kind === "fixes" ? c.rows.map((x) => x.id) : c.kind === "extra" ? c.rows.map((x) => x.id) : c.ids; const rec = ids.map((id) => byId.get(id)?.recording ?? null).find((x) => x !== null && r.reviewed[x]); return rec == null ? undefined : r.reviewed[rec]; };
  /** The answer given, the next row that asks comes up. */
  const answer = (e: LogEntry) => {
    const i = rows.findIndex((x) => x.id === e.id), next = rows[i + 1] ?? rows[i - 1];
    const say = rightFor(lookKindOf(e)), more = !!say && openReasons(e, new Set([rightMark(say, e)])).length > 0;
    r.sayRight(e); setFixing(null);
    // a row that still asks something else stays up
    if (looking && !more) { if (next) openPhoto(next.recording, next.id); else openPhoto(null); }
  };

  const menu = (rs: LogEntry[]): MenuEntry[] => {
    const one = rs.length === 1 ? rs[0] : null, live = rs.filter((x) => !x.voided), gone = rs.filter((x) => x.voided), fixable = live.filter((x) => !isExtra(x));
    const recs = [...new Set(rs.map((x) => x.recording).filter((x): x is number => x !== null))], sheet = one?.recording != null ? r.rows.filter((x) => x.recording === one.recording && !x.voided) : [];
    const out: MenuEntry[] = [];
    if (one?.recording != null) out.push({ label: "Show its photo", icon: <FileImage size={16} />, onSelect: () => openRow(one) });
    if (canFix && fixable.length === 1) out.push({ label: "Fix", icon: <Pencil size={16} />, keys: "E", onSelect: () => edit(fixable[0]) });
    if (canFix && fixable.length > 1) out.push({ label: `Fix ${rowsOf(fixable.length)} together`, icon: <Pencil size={16} />, onSelect: () => setChange({ kind: "fixes", rows: fixable }) });
    if (canFix && live.length && live.every(isExtra)) out.push({ label: "Change its kind", icon: <Pencil size={16} />, onSelect: () => askKind(live) });
    if (canType) out.push({ label: one ? "Copy as a new row" : `Copy as ${rowsOf(rs.length)}`, icon: <Copy size={16} />, keys: "Ctrl+D", onSelect: () => duplicate(rs) });
    if (canFix && recs.length === 1) out.push({ label: r.reviewed[recs[0]] ? "Take its photo's review mark off" : "Mark its photo reviewed", icon: <CheckCheck size={16} />, keys: "R", onSelect: () => r.mark(recs[0], !r.reviewed[recs[0]]) });
    if (one) out.push({ label: "History", icon: <HistoryIcon size={16} />, onSelect: () => void leave(() => setHistoryOf(one)) });
    if (canFix && (live.length || gone.length)) out.push("line");
    if (canFix && live.length) out.push({ label: one ? "Void" : `Void ${rowsOf(live.length)}`, icon: <Ban size={16} />, danger: true, keys: "Delete", onSelect: () => voidRows(live) });
    if (canFix && gone.length) out.push({ label: gone.length === 1 ? "Put back" : `Put back ${rowsOf(gone.length)}`, icon: <Undo2 size={16} />, onSelect: () => setChange({ kind: "restore", ids: gone.map((x) => x.id), what: gone.length === 1 ? whatOf(gone[0]) : rowsOf(gone.length) }) });
    if (canFix && one && sheet.length > 1) {
      const prod = sheet.filter((x) => !isExtra(x));
      out.push("line", { label: `Fix this photo's ${rowsOf(prod.length)}`, disabled: !prod.length, onSelect: () => setChange({ kind: "fixes", rows: prod }) }, { label: `Void this photo's ${rowsOf(sheet.length)}`, danger: true, onSelect: () => voidRows(sheet) });
    }
    return out;
  };
  const { wrap, ticked, opens } = useRowWork(rows, {
    current: at, onOpen: openRow, onEdit: edit, onEditMany: canFix ? (rs) => { const some = rs.filter(canEdit); if (some.length === 1) edit(some[0]); else if (some.length) setChange({ kind: "fixes", rows: some }); } : undefined, onVoid: voidRows, onDuplicate: canType ? duplicate : undefined, menu,
    onUndo: undo ? () => setChange(undo) : undefined,
    onStep: (dir) => { const id = stepPaper(r.order, photo, dir); if (id !== null) void leave(() => openPhoto(id)); },
    keys: {
      n: () => { const next = nextToReview(r.order.map((id) => ({ id })), r.reviewed, photo); if (next) void leave(() => openPhoto(next.id)); },
      r: () => { if (canFix && photo !== null && r.photos[photo]) r.mark(photo, !r.reviewed[photo]); },
    },
  });

  // the ring of a row: what its menu, its cells and its photo offer, each always at its own place
  const ringOf = (row: Element): RingOf | null => {
    // a row of the table, or its card on a phone
    const e = byId.get(Number(row.querySelector("[data-row-key]")?.getAttribute("data-row-key") ?? NaN));
    if (!e) return null;
    const say = canAccept && !e.voided && r.needsLook(e) ? r.sayOf(e) : null, rec = e.recording, mo = e.placedMo || e.mo, gone = !!e.voided, may = canFix ? undefined : "Your account does not change records";
    const size = 18, no = gone ? "It is voided" : undefined;
    return { kind: "Row", name: whatOf(e), mark: row.closest("tr[data-row]") ?? row, items: [
      { id: "photo", label: "Photo", icon: <FileImage size={size} />, says: "The paper it was read from", off: rec === null ? "It has no photo" : undefined, run: () => openRow(e) },
      { id: "right", label: say || "It is right", icon: <Check size={size} />, says: "Keeps it as it is written; it asks no more", off: say ? undefined : no ?? "It asks for no answer", run: () => answer(e) },
      { id: "fix", label: "Fix", icon: <Pencil size={size} />, says: "Opens the row beside its photo to put it right", off: may ?? no, run: () => (isExtra(e) ? askKind([e]) : edit(e)) },
      { id: "copy", label: "Copy as new", icon: <Copy size={size} />, says: "A new row typed from this one", off: canType ? undefined : "Only on a single day, by who records papers", run: () => duplicate([e]) },
      { id: "reviewed", label: "Photo reviewed", icon: <CheckCheck size={size} />, says: "All of its photo's rows are looked at", off: may ?? (rec === null ? "It has no photo" : r.reviewed[rec] ? "It is reviewed already" : undefined), run: () => { if (rec !== null) r.mark(rec, true); } },
      { id: "order", label: "Its order", icon: <ExternalLink size={size} />, says: "The order its pieces went to", off: mo ? undefined : "It is on no order", run: () => { const to = dayHref(traceHref({ mo, line: e.line }), d); if (!openLook(to)) void leave(() => router.push(to)); } },
      { id: "history", label: "History", icon: <HistoryIcon size={size} />, says: "Who changed it and when", run: () => void leave(() => setHistoryOf(e)) },
      gone ? { id: "void", label: "Put back", icon: <Undo2 size={size} />, says: "It counts again, once you confirm", off: may, run: () => setChange({ kind: "restore", ids: [e.id], what: whatOf(e) }) }
        : { id: "void", label: "Void", icon: <Ban size={size} />, says: "It counts no more, once you confirm; it can be put back", off: may, run: () => voidRows([e]) },
    ] };
  };
  useRowRing(ringOf);

  // rows copied in Excel and pasted anywhere outside a field are added to be reviewed and saved
  const add = useCallback((more: (t: TypedRow[]) => TypedRow[]) => setTyped((t) => [...t, ...more(t)]), [setTyped]);
  usePastedRows(canType && !looking, (text) => add((t) => typedOfPaste(text, feed.from, Math.max(0, ...t.map((x) => x.key)) + 1)));
  const addRow = () => add((t) => [blankTyped(Math.max(0, ...t.map((x) => x.key)) + 1, feed.from, t.at(-1) ?? { shift: chosen?.shift ?? (d.shift === "full" ? "" : d.shift === "day" ? "Day" : "Night") })]);

  // a quantity typed in its cell: what it moves is shown at once, a second Enter saves
  const fixCell = (row: LogEntry, part: Partial<LogFix>) => new Promise<void>((ok, no) => { settle.current = { ok, no: () => no(new Error("Not saved. Press Enter to see what it changes, or Escape")) }; setChange({ kind: "fix", row, preset: { ...fixOf(row), ...part } }); });
  const settle = useRef<{ ok: () => void; no: () => void } | null>(null);
  const answers = (e: LogEntry): ReactNode => {
    if (!r.needsLook(e)) return null;
    const say = canAccept ? r.sayOf(e) : null;
    if (lookKindOf(e) === "Missing from a parts map") return <span className="new-answers">{mapLines.includes(e.line) && e.review?.some((w) => missingPartOf(w) !== null) && <Button onClick={() => setMapRow(e)}>Add it to the map</Button>}<Link href={rowMapHref(e)}>Open the parts map</Link></span>;
    return <span className="new-answers">{say && <Button onClick={() => answer(e)}>{say}</Button>}{canEdit(e) && <Button variant={say ? "quiet" : undefined} onClick={() => edit(e)}>Fix</Button>}</span>;
  };
  const orderLink = (e: LogEntry, to: { mo?: string; bom?: string }, face: ReactNode) => <Link href={dayHref(traceHref({ ...to, line: e.line }), d)}>{face}</Link>;
  const wentCell = (e: LogEntry) => {
    if (e.voided) return <span className="new-two"><Status tone="unknown">Voided</Status><span className="hd-muted">{[e.voided.by, e.voided.reason].filter(Boolean).join(": ")}</span></span>;
    if (isExtra(e)) return <span className="new-two"><span><Badge>Extra</Badge></span><span className="hd-muted">{e.mo ? orderLink(e, { mo: e.mo }, e.mo) : "On no order"}</span></span>;
    const c = countedOf(e);
    return (
      <span className="new-two">
        <span>{e.placedMo ? orderLink(e, { mo: e.placedMo }, e.placed.startsWith(e.placedMo) ? e.placedMo : e.placed) : e.went ? WENT_LABEL[e.went.at] : e.placed || NONE}{e.offWeek && <> <Status tone="unknown">Off the week</Status></>}</span>
        <span className="hd-muted" title={c.why}>{feed.waits[e.id] ?? (e.went && e.went.at !== "orders" ? (e.placedMo ? WENT_LABEL[e.went.at] : e.went.at === "step" ? "" : e.placed) : placedRest(e))}</span>
      </span>
    );
  };
  const beside = photo !== null;
  const columns: Column<LogEntry>[] = [
    { id: "part", header: "Part", value: (e) => componentName(e.part) || "No part name", width: beside ? 170 : 220, pinned: true, cell: (e) => <NamedPart part={e.part}><b>{componentName(e.part) || "No part name"}</b><RowKey id={e.id} />{photo !== null && e.recording === photo && <RowMark is="photo" />}{e.id === at && <RowMark is="current" />}{e.voided && <RowMark is="voided" />}{(e.partsName || e.partsNo) && <span className="hd-muted new-one" title={e.partsName || e.partsNo}>{e.partsName || e.partsNo}</span>}</NamedPart> },
    ...(isPeriod ? [{ id: "day", header: "Day", value: (e: LogEntry) => e.day, kind: "date" as const, width: 90, cell: (e: LogEntry) => formatDayShort(e.day) }] : []),
    { id: "bom", header: "BoM", value: (e) => (isExtra(e) ? `Extra, ${e.extra}` : e.bom || e.fg || null), width: looking ? 130 : 160, cell: (e) => (isExtra(e) ? <span className="hd-muted">{e.extra}</span> : e.bom || e.fg ? <span className="new-two"><span>{e.line === "TR" ? orderLink(e, { bom: e.bom || e.fg }, e.bom || e.fg) : e.placedMo ? orderLink(e, { mo: e.placedMo }, e.bom || e.fg) : e.bom || e.fg}</span>{e.bom && e.fg && e.fg !== e.bom && <span className="hd-muted">{e.fg}</span>}</span> : NONE) },
    { id: "qty", header: "Quantity", value: (e) => e.qty, kind: "number", width: looking ? 88 : 100, total: looking ? undefined : "sum", cell: (e) => {
      const pcs = isExtra(e) ? null : pieces ? pieces[e.id] : e.partsNo ? recordedPieces(e) : null;
      const face = <EditCell label={`Quantity of ${whatOf(e)}`} value={e.qty} kind="number" disabled={!canEdit(e)} check={(v) => (typeof v === "number" && v > 0 && Number.isInteger(v) ? null : "A whole number above 0; to take the row out, void it")} onSave={(v) => fixCell(e, { qty: v as number })} />;
      return pcs !== null && pcs !== e.qty ? <span className="new-two">{face}<span className="hd-muted">{formatFigure(pcs)} pieces</span></span> : face;
    } },
    ...(looking ? [] : [
      { id: "machine", header: "Machine", value: (e: LogEntry) => e.machine || null, width: 130, hidden: beside, cell: (e: LogEntry) => <span className="new-two"><span>{e.machine || NONE}</span><span className="hd-muted">{e.stage}</span></span> },
      { id: "stage", header: "Stage", value: (e: LogEntry) => e.stage || null, width: 110, hidden: true },
      { id: "shift", header: "Shift", value: (e: LogEntry) => e.shift || null, width: 75, hidden: beside || d.shift !== "full" },
      { id: "went", header: "Where it went", value: (e: LogEntry) => (e.voided ? "Voided" : isExtra(e) ? "Extra" : e.placed || null), width: 205, hidden: beside, cell: wentCell },
    ]),
    { id: "why", header: "Why it asks", value: (e) => (r.needsLook(e) ? whyOf(e) : null), width: beside ? 260 : looking ? 320 : 290, cell: (e) => (r.needsLook(e) ? <span className="new-ask"><span title={whyOf(e)}>{shortWhy(e)}</span>{answers(e)}</span> : e.changed && !e.voided ? <span className="hd-muted">Fixed here</span> : null) },
    { id: "note", header: "Note", value: (e) => ownNote(e.note) || null, width: 220, hidden: true },
  ];
  const excel = (rs: LogEntry[]) => rs.map((e) => ({ ...(isPeriod ? { Day: e.day } : {}), Shift: e.shift, Department: e.dept ?? "", Stage: e.stage, Machine: e.machine, FG: e.fg, BoM: e.bom, Part: componentName(e.part), "Parts #": e.partsName || e.partsNo, Quantity: e.qty, Pieces: isExtra(e) ? null : recordedPieces(e) ?? e.qty, "Where it went": e.voided ? "Voided" : isExtra(e) ? `Extra, ${e.extra}` : e.placed, "Why it asks": whyOf(e), Note: e.note }));

  const dayPhotos = [...new Set(r.rows.map((e) => e.recording).filter((x): x is number => x !== null))], left = dayPhotos.filter((id) => !r.reviewed[id]);
  const reviewDay = async () => { if (await confirm({ title: `Mark ${left.length === 1 ? "the photo left" : `the ${formatFigure(left.length)} photos left`} reviewed?`, body: `${toLook.length ? `${rowsOf(toLook.length)} still ask for a look and will ask no more. ` : ""}A change on a reviewed photo then needs its reason.`, confirm: "Mark the day reviewed" })) for (const id of left) r.mark(id, true); };
  const dayDone = canFix && !isPeriod && dayPhotos.length > 0 && <Button variant={looking ? "main" : undefined} icon={<CheckCheck size={16} aria-hidden />} disabled={!left.length} onClick={() => void reviewDay()}>{left.length ? "Mark the day reviewed" : "The day is reviewed"}</Button>;
  const missing = missingCells(feed.grid, d.shift);
  const reset = () => { setLine(""); setStages([]); setQ(""); setWhy(""); setCell(""); setGroup(""); setShow(""); setKind(""); };
  const on = (line ? 1 : 0) + (looking ? (why ? 1 : 0) + (inGroup ? 1 : 0) : (stages.length ? 1 : 0) + (needle ? 1 : 0) + (chosen ? 1 : 0) + (show !== "live" ? 1 : 0) + (isPeriod ? 1 : 0));
  const set = photo === null ? undefined : r.photos[photo];
  const askedNow = current && r.needsLook(current) && !fixing ? current : null;

  const { onShown, shown } = useShown(rows, (e) => String(e.id)), writeExcel = (shown: LogEntry[]) => downloadXlsx(excel(shown), `Records ${feed.from}${isPeriod ? ` to ${feed.to}` : ""}`, looking ? "To look at" : "Records");
  const table = wrap(
    <DataTable key={view} onShown={onShown} fill={!printing && !typed.length} full phone="cards" onOpen={opens} pageSize={typed.length ? 25 : undefined} name={`records-${view}`} label={looking ? "Rows to look at" : "Recorded rows"} noun={{ one: "row", other: "rows" }}
      toolbar={looking ? <>{looks.rows > 0 && <CountFilter label="Why they ask" value={why ? [why] : []} onChange={(v) => setWhy(v.find((x) => x !== why) ?? "")} options={looks.kinds.map((k) => ({ value: k.kind, label: k.kind, count: k.count }))} />}{dayDone}</> : undefined}
      columns={columns} rows={rows} rowKey={(e) => String(e.id)} openKey={at === null ? null : String(at)}
      rowTone={(e) => (e.voided || isExtra(e) ? undefined : ["Not counted", "Over plan"].includes(countedOf(e).word) ? "danger" : !looking && r.needsLook(e) ? "warning" : undefined)}
      bulk={canFix || canType ? (picked, clear) => <><Ticked rows={picked} into={ticked} /><Bulk rows={picked} menu={menu(picked)} clear={clear} /></> : undefined}
      empty={looking ? <Empty title={toLook.length ? "Nothing here asks for a look" : "Every row is looked at"} action={toLook.length ? <Button onClick={reset}>Show what is left</Button> : <Button onClick={() => router.push(href("rows"))}>See all rows</Button>}>{toLook.length ? "Another machine or reason still has some." : `Nothing of ${formatDayShort(feed.to)} waits.`}</Empty>
        : <Empty title={!r.rows.length ? "Nothing is recorded on this day" : "No row matches"} action={r.rows.length ? <Button onClick={reset}>Clear the filters</Button> : undefined}>{chosen ? `No ${chosen.shift.toLowerCase()} paper from ${deptLabel(chosen.dept)} yet.` : "The rows show once the papers are recorded."}</Empty>}
      note={<>{narrow ? <>This photo&apos;s rows. <button type="button" className="new-link" onClick={() => setWhole(true)}>Show all {formatFigure(all.length)}</button></> : !looking && photo !== null && whole && <button type="button" className="new-link" onClick={() => setWhole(false)}>Only this photo&apos;s rows</button>} <span className="new-wide-only">Press a row for its photo, twice to fix it; the right button has the rest.</span></>} />,
  );

  return (
    <>
      {dialog}
      <DataPage
        title={looking ? "Records to look at" : "All recorded rows"}
        strip={<>
          <Strip label="Records" views={<DayTabs here={view} records floor={floor} />} sub={<RowsInside here={view} records floor={floor} counts={{ look: r.rows.filter(r.needsLook).length }} />} line={<LineFilter value={line} onPick={setLine} />} shift={d.shift}
            filters={looking ? groups.length > 1 && <span className="new-narrow"><Choice label="Machine and shift" all="Every machine" value={inGroup} onChange={setGroup} options={groups.map(([g, n]) => ({ value: g, label: g.replace("~", ", "), count: n }))} /></span> : <>
              <DateRange label="Several days" value={isPeriod ? { from: feed.from, to: feed.to } : null} onChange={(p) => go(p && p.from < p.to ? { from: p.from, to: p.to, day: p.to } : { from: "", to: "" })} />
              <Choices label="Stage" value={stages} onChange={setStages} options={stageNames.map((s) => ({ value: s, label: s, count: lineRows.filter((e) => e.stage === s && !e.voided).length }))} />
              <Choice label="Paper" all="Every paper" value={cell} onChange={setCell} options={feed.grid.flatMap((g) => g.rows.flatMap((x) => (["Day", "Night"] as const).map((s) => ({ value: paperKey(x.dept, s), label: `${x.label} ${g.shop === "TR" ? "TR" : "LV/MB"}, ${s.toLowerCase()}` }))))} />
              <Choice label="Which rows" all={SHOWS.live} value={show === "live" ? "" : show} onChange={(v) => { setKind(""); setShow(v); }} options={(Object.keys(SHOWS) as Show[]).filter((s) => s !== "live").map((s) => ({ value: s, label: SHOWS[s] }))} />
            </>}
            find={looking ? undefined : { label: "Search in these rows", placeholder: "BoM, part or order", value: q, onChange: setQ }} on={on} onClear={reset} drops={looking ? undefined : ["from", "to"]}
            actions={<>
              {canType && !looking && <Button icon={<Plus size={16} aria-hidden />} onClick={addRow}>Type a row</Button>}
              {!looking && dayDone}
            </>}
            print={looking ? undefined : { run: print, off: !rows.length }} excel={{ run: () => writeExcel(shown()), off: !rows.length }} />
          {looking && oneMap && <p className="new-says"><Link href={partsMapHref("TR", oneMap.bom)}>Fix the parts map of {oneMap.bom}</Link> and {rowsOf(oneMap.rows)} ask no more.</p>}
          {pieces && <p className="new-says"><b>These rows make the report&apos;s figure: {formatFigure(rows.reduce((n, e) => n + (pieces[e.id] ?? 0), 0))} pieces.</b> <button type="button" className="new-link" onClick={() => go({ output: "" })}>Show every row</button></p>}
          {!looking && !isPeriod && <RowsOrTree tree={false} day={feed.to} />}
          {r.error && <div className="new-says"><Notice tone="danger">{r.error}</Notice></div>}
        </>}
        table={looking && (groups.length > 0 || missing.length > 0) ? (
          <div className="new-look">
            <nav className="new-groups" aria-label="Machines whose rows ask">
              {groups.length > 0 && <button type="button" aria-current={!inGroup || undefined} onClick={() => setGroup("")}><b>All machines</b><span>{formatFigure(asked.length)}</span></button>}
              {groups.map(([g, n]) => <button key={g} type="button" aria-current={inGroup === g || undefined} onClick={() => { setGroup(g); const first = asked.find((e) => groupOf(e) === g); if (first) openRow(first); }}><span>{g.replace("~", ", ").replace(/, $/, "")}</span><span>{formatFigure(n)}</span></button>)}
              {missing.length > 0 && <><h2>No paper yet</h2>{missing.map((m) => <Link key={m.key} href={href("papers", { cell: m.key, paper: "" })}>{deptLabel(m.dept)}, {m.shift}{m.left > 1 && ` (${m.left})`}</Link>)}</>}
            </nav>
            {table}
          </div>
        ) : typed.length ? <div className="new-typing">{table}<TypedRows rows={typed} set={setTyped} line={line} day={feed.from} into={set ? photo : null} onSaved={() => { setTyped([]); router.refresh(); }} /></div> : table}
        panel={historyOf ? <SidePanel panelKey={`h${historyOf.id}`} title={`History of ${whatOf(historyOf)}`} sub={`${formatDayShort(historyOf.day)}, ${historyOf.shift}`} onClose={() => setHistoryOf(null)}><RowHistory query={`table=TrackRow&id=${historyOf.id}`} label={whatOf(historyOf)} onRestored={() => router.refresh()} /></SidePanel>
          : set && photo !== null ? (
            <PhotoPanel rows={r.rows.filter((e) => e.recording === photo && !e.voided)} id={photo} set={set} band={band} order={r.order} reviewed={r.reviewed} canFix={canFix} onMark={r.mark} more={feed.tabs.byPaper[photo]}
              onOpen={(id) => void leave(() => openPhoto(id))} onClose={() => void leave(() => openPhoto(null))}
              above={fixing ? <FixBeside key={fixing.row.id} change={fixing} typed={typing} reviewed={lockOf(fixing)} onClose={() => setFixing(null)} onDone={done} look={r.needsLook(fixing.row) ? <p>{whyOf(fixing.row)}</p> : undefined} />
                : askedNow && looking ? <section className="new-asked"><b>{whatOf(askedNow)}</b><p>{whyOf(askedNow)}</p>{answers(askedNow)}</section> : undefined} />
          ) : fixing ? <SidePanel panelKey={`f${fixing.row.id}`} title="Fix the row" sub="Typed, no photo" onClose={() => void leave(() => undefined)}><FixBeside key={fixing.row.id} change={fixing} typed={typing} reviewed={lockOf(fixing)} onClose={() => setFixing(null)} onDone={done} /></SidePanel> : undefined}
      />
      {mapRow && <AddToMap row={mapRow} onClose={() => setMapRow(null)} onSaved={(what) => { setMapRow(null); toast(what); router.refresh(); }} />}
      {change && <ChangeDialog change={change} reviewed={lockOf(change)} onClose={() => { setChange(null); settle.current?.no(); settle.current = null; }} onDone={(c) => { settle.current?.ok(); settle.current = null; done(c); }} />}
    </>
  );
}

/** The ticked rows: their sum, and what is done on them all. */
export function Bulk({ rows, menu, clear }: { rows: LogEntry[]; menu: MenuEntry[]; clear: () => void }) {
  const live = rows.filter((e) => !e.voided);
  return <>
    <Sums items={[{ label: "In all", amounts: live.map((e) => ({ value: e.qty, unit: "as written" })) }]} />
    {menu.filter((m) => m !== "line").map((m) => <Button key={m.label} variant={m.danger ? "danger" : undefined} icon={m.icon} onClick={() => { m.onSelect(); clear(); }}>{m.label}</Button>)}
  </>;
}
