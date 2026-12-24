"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Ban, Check, FileText, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { Badge, Button, CountFilter, DataTable, DateRange, EditCell, Empty, Link, Notice, PageBar, SearchInput, Segmented, Select, Status, useConfirm, type Column, type MenuEntry } from "hadi-next";
import { DataPage } from "hadi-next/templates";
import { deleteCloseoutEntries, setCloseoutMo, setCloseoutStatus } from "@/app/handover/actions";
import { downloadXlsx } from "@/components/ExportButton";
import { RowKey, Ticked, useRowWork } from "@/components/new/records/useRowWork";
import { useAddress, useGo } from "@/components/new/useAddress";
import { CLOSEOUT_DONE_STATUS, CLOSEOUT_OPEN_STATUS, CLOSEOUT_STATUSES, EMPTY_CLOSEOUT_FILTERS, closeoutItemTotals, clusterBySoi, filterCloseoutEntries, groupCloseoutEntries, isCancelledStatus, isDoneStatus, isOpenStatus, splitRowsUnderParents, visibleCloseoutEntries, type CloseoutEntryView, type CloseoutScope } from "@/lib/domain/closeout";
import { formatDate, formatDayShort, formatFigure } from "@/lib/domain/format";
import { LINE_NAME, lineParam, PRODUCT_LINES, resolveLine, type ProductLine } from "@/lib/domain/lines";
import { traceHref } from "@/lib/domain/links";
import { newHref } from "@/lib/domain/newPages";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import type { Result } from "@/lib/domain/result";
import { LOGGED_HOW } from "@/lib/tracking/closingFeed";
import { HandoverViews, type ViewProps } from "./HandoverViews";
import { CancelForm, EditForm } from "./LogForms";
import { LogPanel } from "./LogPanel";

const NONE = "–";
const some = (n: number, one: string) => `${formatFigure(n)} ${one}${n === 1 ? "" : "s"}`;

/** A line of the log: one closing, or the rows that are the same closing, read as one with their total. */
export interface LogLine { id: number; head: CloseoutEntryView; rows: CloseoutEntryView[]; qty: number; notes: CloseoutEntryView["notes"] }
export const lineWords = (l: LogLine) => `${l.head.closeoutMo || l.head.product}, ${some(l.qty, "piece")}`;
export const daysOf = (l: LogLine) => { const days = l.rows.map((r) => r.dateISO).sort(); return days[0] === days.at(-1) ? formatDayShort(days[0]) : `${formatDayShort(days[0])} to ${formatDayShort(days.at(-1)!)}`; };
const linesOf = (entries: readonly CloseoutEntryView[]): LogLine[] => groupCloseoutEntries(splitRowsUnderParents(clusterBySoi(entries)))
  .map((g) => ({ id: g.rows[0].id, head: g.rows[0], rows: g.rows, qty: g.qty, notes: g.rows.flatMap((r) => r.notes).sort((a, b) => b.atISO.localeCompare(a.atISO)) }));
/** What was just done to the log, and how it is taken back. */
interface Said { ok: boolean; text: string; undo?: number[] }
export type Send = (action: (fd: FormData) => Promise<Result<unknown>>, fields: Record<string, string>, done: string, after?: () => void, undo?: number[]) => Promise<string | null>;

/** Handover, On the closing log: every row not closed on the ERP yet. Its number is typed in its cell; Done moves it to the
 *  closed list; a press opens its notes, its rows and the rest of what can be done to it. */
export function LogView({ entries, scope, totalRows, knownSois, d, can, counts, mtr }: ViewProps & { entries: CloseoutEntryView[]; scope: CloseoutScope; totalRows: number; knownSois: string[]; d: PageDay; can: Record<ProductLine, boolean> }) {
  const router = useRouter(), go = useGo(), [confirm, dialog] = useConfirm(), [pending, start] = useTransition();
  const [lineRaw, setLine] = useAddress("lineOf"), line = lineParam(lineRaw) ?? "", [q, setQ] = useAddress("q"), [status, setStatus] = useAddress("status"), [product, setProduct] = useAddress("product"), [open, setOpen] = useAddress("open");
  const [msg, setMsg] = useState<Said | null>(null), [form, setForm] = useState<{ line: LogLine; kind: "edit" | "cancel" } | null>(null);
  const noNumber = status === "number", f = { ...EMPTY_CLOSEOUT_FILTERS, q, status: noNumber ? "" : status, line, mo: noNumber ? "missing" as const : "all" as const };
  const pick = (withProduct: string) => filterCloseoutEntries(visibleCloseoutEntries(entries, f), { ...f, product: withProduct });
  const all = pick(""), picked = product ? pick(product) : all, lines = linesOf(picked), at = lines.find((l) => String(l.id) === open) ?? null;
  const statuses = useMemo(() => [...new Set([...CLOSEOUT_STATUSES, ...entries.map((e) => e.status)])].filter((s) => !isDoneStatus(s)), [entries]);
  const canEdit = (l: LogLine) => can[resolveLine(l.head.line)], elsewhere = scope.kind === "all" ? 0 : Math.max(0, totalRows - entries.length);

  const send: Send = (action, fields, done, after, undo) => new Promise((answer) => start(async () => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.set(k, v);
    const r = await action(fd).catch(() => ({ ok: false as const, error: "The answer did not come back: refresh the page to see whether it was saved." }));
    setMsg({ ok: r.ok, text: r.ok ? done : r.error, undo: r.ok ? undo : undefined });
    if (r.ok) { after?.(); router.refresh(); }
    answer(r.ok ? null : r.error);
  }));
  const ids = (ls: readonly LogLine[]) => ls.flatMap((l) => l.rows.map((r) => r.id));
  const moveTo = (ls: readonly LogLine[], next: string, words: string, undo?: number[]) => send(setCloseoutStatus, { ids: ids(ls).join(","), status: next }, words, undefined, undo);
  const finish = async (ls: readonly LogLine[], after?: () => void) => {
    const mine = ls.filter((l) => canEdit(l) && !isDoneStatus(l.head.status));
    if (!mine.length) return;
    if (mine.length > 1 && !(await confirm({ title: `Mark ${some(mine.length, "line")} closed?`, confirm: `Mark ${formatFigure(mine.length)} closed`, body: `${some(mine.reduce((n, l) => n + l.qty, 0), "piece")} move to the closed list, on today.` }))) return;
    await moveTo(mine, CLOSEOUT_DONE_STATUS, `${mine.length === 1 ? lineWords(mine[0]) : some(mine.length, "line")} closed: on the closed list now.`, ids(mine));
    after?.();
  };
  const undo = () => { if (msg?.undo) void send(setCloseoutStatus, { ids: msg.undo.join(","), status: CLOSEOUT_OPEN_STATUS }, "Open again."); };
  const remove = async (ls: readonly LogLine[], after?: () => void) => {
    const mine = ls.filter(canEdit), rows = mine.flatMap((l) => l.rows);
    if (!rows.length || !(await confirm({ title: `Delete ${rows.length === 1 ? "this row" : some(rows.length, "row")}?`, confirm: "Delete", danger: true, body: <><p>{rows.length === 1 ? "It leaves" : "They leave"} the log. What the floor finished waits again under To log.</p><ul>{rows.slice(0, 8).map((r) => <li key={r.id}>{r.closeoutMo || r.product}, {formatDayShort(r.dateISO)}, {some(r.qty, "piece")}{r.soi ? `, ${r.soi}` : ""}</li>)}{rows.length > 8 && <li>and {some(rows.length - 8, "more row")}</li>}</ul></> }))) return;
    await send(deleteCloseoutEntries, { ids: rows.map((r) => r.id).join(",") }, `${some(rows.length, "row")} deleted.`, () => { if (mine.some((l) => String(l.id) === open)) setOpen(""); });
    after?.();
  };
  const actionsOf = (l: LogLine): MenuEntry[] => !canEdit(l) ? [] : [
    { label: "Mark closed", icon: <Check size={16} />, onSelect: () => void finish([l]) },
    { label: l.rows.length > 1 ? `Edit its ${l.rows.length} rows` : "Edit", icon: <Pencil size={16} />, keys: "E", onSelect: () => setForm({ line: l, kind: "edit" }) },
    isCancelledStatus(l.head.status) ? { label: "Open again", icon: <RotateCcw size={16} />, onSelect: () => void moveTo([l], CLOSEOUT_OPEN_STATUS, "Open again.") } : { label: "Cancel it", icon: <Ban size={16} />, onSelect: () => setForm({ line: l, kind: "cancel" }) },
  ];
  const menu = (ls: LogLine[]): MenuEntry[] => {
    const one = ls.length === 1 ? ls[0] : null, mine = ls.filter(canEdit), out: MenuEntry[] = [];
    if (one) out.push({ label: "Open its notes and rows", icon: <FileText size={16} />, onSelect: () => setOpen(String(one.id)) }, ...actionsOf(one));
    else if (mine.length) out.push({ label: `Mark ${mine.length} closed`, icon: <Check size={16} />, onSelect: () => void finish(mine) });
    if (mine.length) out.push("line", { label: one ? "Delete" : `Delete ${mine.length} lines`, icon: <Trash2 size={16} />, danger: true, keys: "Delete", onSelect: () => void remove(mine) });
    return out;
  };
  const { wrap, ticked } = useRowWork(lines, { current: at?.id ?? null, onOpen: (l) => setOpen(String(l.id)), onEdit: (l) => { if (canEdit(l)) setForm({ line: l, kind: "edit" }); }, onVoid: (ls) => void remove(ls), menu });

  const beside = at !== null, orders = (l: LogLine) => [...new Set(l.rows.map((r) => r.mo).filter((m): m is string => !!m))];
  const columns: Column<LogLine>[] = [
    { id: "mo", header: "Order", value: (l) => orders(l).join(", ") || null, width: 190, pinned: true, cell: (l) => <span className="new-two"><RowKey id={l.id} />{l.id === at?.id && <i data-current hidden />}<span>{orders(l).length ? orders(l).map((mo, i) => <span key={mo}>{i > 0 && ", "}<Link href={dayHref(newHref(traceHref({ mo, line: resolveLine(l.head.line) })), d)}><b>{mo}</b></Link></span>) : <span className="hd-muted">No order named</span>}</span><span className="hd-muted">{l.head.bom.boms.join(" / ") || NONE}</span></span> },
    { id: "day", header: "Day", value: (l) => l.head.dateISO, kind: "date", width: 120, cell: daysOf },
    { id: "soi", header: "SOI", value: (l) => l.head.soi, width: 120, hidden: beside },
    { id: "product", header: "Component", value: (l) => l.head.product, width: 150, cell: (l) => <span className="new-two"><span>{l.head.product}</span>{l.rows.length > 1 && <span className="hd-muted">{l.rows.length} closings together</span>}{l.rows.some((r) => r.splitFromId !== null) && <span className="hd-muted">Split from another row</span>}</span> },
    { id: "qty", header: "Pieces", value: (l) => l.qty, kind: "number", width: 95, total: "sum", cell: (l) => <b>{formatFigure(l.qty)}</b> },
    { id: "number", header: "ERP number", value: (l) => l.head.closeoutMo || null, width: 190, cell: (l) => <EditCell key={l.head.closeoutMo} label={`ERP number of ${orders(l)[0] ?? l.head.product} ${l.head.product}`} value={l.head.closeoutMo || null} disabled={!canEdit(l) || pending}
      onSave={async (v) => { const wrong = await send(setCloseoutMo, { ids: ids([l]).join(","), closeoutMo: String(v ?? "") }, `ERP number of ${l.head.product} saved.`); if (wrong) throw new Error(wrong); }}>{l.head.closeoutMo || <span className="hd-muted">{canEdit(l) ? "Type the number" : "No number yet"}</span>}</EditCell> },
    { id: "status", header: "State", value: (l) => l.head.status, width: 200, cell: (l) => <span className="new-answers">{!isOpenStatus(l.head.status) && <Status tone={l.head.tone === "bad" ? "danger" : l.head.tone === "warn" ? "warning" : "neutral"}>{l.head.status}</Status>}{canEdit(l) && !isCancelledStatus(l.head.status) ? <Button icon={<Check size={16} aria-hidden />} disabled={pending} onClick={() => void finish([l])}>Mark closed</Button> : isOpenStatus(l.head.status) && "Waits to be closed"}</span> },
    { id: "notes", header: "Notes", value: (l) => l.notes[0]?.text ?? null, width: 300, hidden: beside, cell: (l) => l.notes.length ? <span className="new-two"><span className="new-one" dir="auto" title={l.notes[0].text}>{l.notes[0].blockedItem && <Badge tone="danger">{l.notes[0].blockedItem}</Badge>} {l.notes[0].text}</span>{l.notes.length > 1 && <span className="hd-muted">{formatFigure(l.notes.length - 1)} earlier</span>}</span> : NONE },
    { id: "by", header: "Logged by", value: (l) => [...new Set(l.rows.map((r) => r.by).filter(Boolean))].join(", ") || null, width: 120, hidden: beside },
  ];
  const totals = closeoutItemTotals(all, [], product), reset = () => { setLine(""); setQ(""); setStatus(""); setProduct(""); };
  const period = scope.kind === "all" ? null : scope.kind === "day" ? { from: scope.iso, to: scope.iso } : { from: scope.from, to: scope.to }, narrowed = line || q.trim() || status || product;
  return (
    <>
      {dialog}
      <DataPage
        title="On the closing log"
        strip={<>
          <div className="new-bar new-wide"><PageBar label="Handover: views and filters" views={<HandoverViews here="logged" counts={counts} mtr={mtr} />} on={[line, q.trim(), status, period].filter(Boolean).length}
            filters={<div className="new-picks">
              <Segmented label="Line" value={line || "all"} onChange={(v) => setLine(v === "all" ? "" : v)} options={[{ value: "all", label: "All lines" }, ...PRODUCT_LINES.map((l) => ({ value: l, label: LINE_NAME[l] }))]} />
              <SearchInput label="Search in the log" placeholder="Filter the log" value={q} onChange={setQ} />
              <Select aria-label="State" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="Every open row" options={[{ value: "number", label: "No ERP number yet" }, ...statuses.map((s) => ({ value: s, label: s }))]} />
              <DateRange label="Logged from and to" value={period} onChange={(p) => go({ log: p ? (p.from === p.to ? p.from : `${p.from}..${p.to}`) : "" })} />
            </div>} /></div>
          {totals.length > 1 && <CountFilter label="Pieces by component" value={product ? [product] : []} onChange={(v) => setProduct(v.find((x) => x !== product) ?? "")} options={totals.map((t) => ({ value: t.product, label: t.product, count: t.qty }))} />}
          {msg && <div className="new-says"><Notice tone={msg.ok ? "success" : "danger"}>{msg.text}{msg.undo && <> <Button disabled={pending} onClick={undo}>Undo</Button></>}</Notice></div>}
        </>}
        table={wrap(<DataTable fill name="handover-log" label="On the closing log" noun={{ one: "line", other: "lines" }} columns={columns} rows={lines} rowKey={(l) => String(l.id)} openKey={at ? String(at.id) : null} rowTone={(l) => (l.head.tone === "bad" && !isCancelledStatus(l.head.status) ? "danger" : undefined)}
          bulk={PRODUCT_LINES.some((l) => can[l]) ? (chosen, clear) => <><Ticked rows={chosen} into={ticked} /><Button icon={<Check size={16} aria-hidden />} disabled={pending} onClick={() => void finish(chosen, clear)}>Mark closed</Button><Button variant="danger" icon={<Trash2 size={16} aria-hidden />} disabled={pending} onClick={() => void remove(chosen, clear)}>Delete</Button></> : undefined}
          onExport={(list) => void downloadXlsx(list.flatMap((l) => l.rows).map((r) => ({ Date: formatDate(r.dateISO), SOI: r.soi ?? "", BoM: r.bom.boms.join(" / "), "FG code": r.fgCode, Component: r.product, "ERP number": r.closeoutMo, Order: r.mo ?? "", Pieces: r.qty, State: r.status, "Logged by": r.by ?? "", Notes: r.notes.map((n) => n.text).join("\n") })), "Closing log", "Closing log")}
          empty={entries.length ? <Empty title="No row matches" action={narrowed ? <Button onClick={reset}>Clear the filters</Button> : undefined}>A cancelled row shows when its state is picked. A closed one is on the closed list.</Empty> : <Empty title={period ? "Nothing waits from these days" : "Nothing waits to be closed"} action={elsewhere ? <Button onClick={() => go({ log: "" })}>Show every day</Button> : undefined}>Rows come in from To log, and leave for the closed list once closed.</Empty>}
          note={<>{elsewhere > 0 && <><button type="button" className="new-link" onClick={() => go({ log: "" })}>{formatFigure(elsewhere)} more on other days</button>. </>}<span className="new-wide-only">Press a row for its notes, twice to edit it; the right button has the rest. {LOGGED_HOW.counts}</span></>} />)}
        panel={at ? <LogPanel key={at.id} line={at} d={d} canEdit={canEdit(at)} busy={pending} send={send} actions={actionsOf(at)} onEditRow={(r) => setForm({ kind: "edit", line: { id: r.id, head: r, rows: [r], qty: r.qty, notes: r.notes } })} onRemove={(rows) => void remove([{ ...at, id: rows[0].id, head: rows[0], rows }])} onClose={() => setOpen("")} /> : undefined}
      />
      {form?.kind === "edit" && <EditForm line={form.line} knownSois={knownSois} send={send} onClose={() => setForm(null)} />}
      {form?.kind === "cancel" && <CancelForm line={form.line} send={send} onClose={() => setForm(null)} />}
    </>
  );
}
