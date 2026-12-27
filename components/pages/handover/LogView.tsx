"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Ban, Check, FileText, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { Sums, Badge, Button, CountFilter, DataTable, DateRange, EditCell, Empty, Link, Notice, Status, useConfirm, useMedia, type Column, type MenuEntry } from "hadi-ui";
import { DataPage } from "hadi-ui/templates";
import { deleteCloseoutEntries, setCloseoutMo, setCloseoutStatus } from "@/app/handover/actions";
import { downloadXlsx } from "@/components/downloadXlsx";
import { orderWords } from "@/components/pages/OrderName";
import { RowKey, Ticked, useRowWork } from "@/components/pages/records/useRowWork";
import { useSteps } from "@/components/pages/useSteps";
import { useAddress, useGo } from "@/components/pages/useAddress";
import { useLinksAsk } from "@/components/pages/useLinksAsk";
import { usePrinting } from "@/components/pages/usePrinting";
import { CLOSEOUT_DONE_STATUS, CLOSEOUT_OPEN_STATUS, CLOSEOUT_STATUSES, EMPTY_CLOSEOUT_FILTERS, closeoutItemTotals, clusterBySoi, filterCloseoutEntries, groupCloseoutEntries, isCancelledStatus, isDoneStatus, isOpenStatus, reasonNotes, splitRowsUnderParents, visibleCloseoutEntries, type CloseoutEntryView, type CloseoutScope } from "@/lib/domain/closeout";
import { formatDate, formatDayShort, formatFigure } from "@/lib/domain/format";
import { lineParam, PRODUCT_LINES, resolveLine, type ProductLine } from "@/lib/domain/lines";
import { orderHref, traceHref } from "@/lib/domain/links";
import { isMoNumber, typedMo } from "@/lib/domain/mo";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import type { Result } from "@/lib/domain/result";
import { LOGGED_HOW } from "@/lib/tracking/closingFeed";
import { HandoverViews, type ViewProps } from "./HandoverViews";
import { CancelForm, EditForm } from "./LogForms";
import { LogPanel, type Draft } from "./LogPanel";
import { LineFilter, Strip } from "@/components/pages/strip/Strip";
import { useShown } from "@/components/pages/strip/useShown";
import { OrdersTabs } from "@/components/pages/orders/OrdersTabs";
import { Choice } from "@/components/pages/strip/Choice";
import { RowMark } from "../RowMark";

const NONE = "–";
const some = (n: number, one: string) => `${formatFigure(n)} ${one}${n === 1 ? "" : "s"}`;

/** A line of the log: one closing, or the rows that are the same closing, read as one with their total. */
export interface LogLine { id: number; head: CloseoutEntryView; rows: CloseoutEntryView[]; qty: number; notes: CloseoutEntryView["notes"] }
export const lineWords = (l: LogLine) => `${l.head.closeoutMo || l.head.product}, ${some(l.qty, "piece")}`;
export const daysOf = (l: LogLine) => { const days = l.rows.map((r) => r.dateISO).sort(); return days[0] === days.at(-1) ? formatDayShort(days[0]) : `${formatDayShort(days[0])} to ${formatDayShort(days.at(-1)!)}`; };
const linesOf = (entries: readonly CloseoutEntryView[]): LogLine[] => groupCloseoutEntries(splitRowsUnderParents(clusterBySoi(entries)))
  .map((g) => ({ id: g.rows[0].id, head: g.rows[0], rows: g.rows, qty: g.qty, notes: g.rows.flatMap((r) => r.notes).sort((a, b) => b.atISO.localeCompare(a.atISO)) }));
/** The state each row had before it was moved. */
type Before = { status: string; ids: number[] }[];
const before = (ls: readonly LogLine[]): Before => { const rows = ls.flatMap((l) => l.rows); return [...new Set(rows.map((r) => r.status))].map((status) => ({ status, ids: rows.filter((r) => r.status === status).map((r) => r.id) })); };
/** What was just done to the log, and how it is taken back. */
interface Said { ok: boolean; text: string; undo?: Before }
/** An ERP number as it is typed: the short form gets its beginning back; anything else that is no number is refused. */
export const erpNumber = (v: unknown): string => typedMo(v, "SF01");
export const notErp = (v: unknown): string | null => { const mo = erpNumber(v); return !mo ? "Type the ERP number" : isMoNumber(mo) ? null : "Not an ERP number: write it like SF01/MO/16637, or 16637 alone"; };
export type Send = (action: (fd: FormData) => Promise<Result<unknown>>, fields: Record<string, string>, done: string, after?: () => void, undo?: Before) => Promise<string | null>;

/** Handover, On the closing log: every row not closed on the ERP yet. Its number is typed in its cell; Done moves it to the
 *  closed list; a press opens its notes, its rows and the rest of what can be done to it. */
export function LogView({ entries, scope, totalRows, knownSois, d, can, counts, mtr }: ViewProps & { entries: CloseoutEntryView[]; scope: CloseoutScope; totalRows: number; knownSois: string[]; d: PageDay; can: Record<ProductLine, boolean> }) {
  const router = useRouter(), go = useGo(), [confirm, dialog] = useConfirm(), [pending, start] = useTransition();
  const [lineRaw, setLine] = useAddress("lineOf"), line = lineParam(lineRaw) ?? "", [q, setQ] = useAddress("q"), [status, setStatus] = useAddress("status"), [product, setProduct] = useAddress("product"), [open, setOpen] = useAddress("open");
  const [msg, setMsg] = useState<Said | null>(null), [form, setForm] = useState<{ line: LogLine; kind: "edit" | "cancel" } | null>(null);
  const [drafts, setDrafts] = useState<Record<number, Draft>>({}), asks = useLinksAsk(Object.keys(drafts).length > 0 && "The note typed here"), { printing, print } = usePrinting(), phone = useMedia("(max-width: 640px)");
  const [next, setNext] = useState<number | null>(null);
  // Enter in a number's cell goes on to the next row's, once the page has read the log again
  useEffect(() => {
    if (next === null || pending) return;
    const at = requestAnimationFrame(() => { setNext(null); document.querySelector<HTMLButtonElement>(`[data-erp="${next}"] button`)?.click(); });
    return () => cancelAnimationFrame(at);
  }, [next, pending]);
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
  const moveTo = (ls: readonly LogLine[], next: string, words: string, undo?: Before) => send(setCloseoutStatus, { ids: ids(ls).join(","), status: next }, words, undefined, undo);
  const finish = async (ls: readonly LogLine[], after?: () => void) => {
    const mine = ls.filter((l) => canEdit(l) && !isDoneStatus(l.head.status) && !isCancelledStatus(l.head.status)), bare = mine.filter((l) => !l.head.closeoutMo).length;
    if (!mine.length) return;
    if ((mine.length > 1 || bare) && !(await confirm({ title: `Mark ${mine.length === 1 ? lineWords(mine[0]) : some(mine.length, "line")} closed${bare ? " with no ERP number" : ""}?`, confirm: `Mark ${mine.length === 1 ? "it" : formatFigure(mine.length)} closed`, body: <><p>{some(mine.reduce((n, l) => n + l.qty, 0), "piece")} move to the closed list, on today.</p>{bare > 0 && <p>{mine.length === 1 ? "Its" : bare === mine.length ? "Their" : `The`} ERP number is not typed yet{mine.length > 1 && bare < mine.length ? ` on ${some(bare, "line")}` : ""}. It cannot be closed on the ERP without one.</p>}</> }))) return;
    await moveTo(mine, CLOSEOUT_DONE_STATUS, `${mine.length === 1 ? lineWords(mine[0]) : some(mine.length, "line")} closed: on the closed list now.`, before(mine));
    after?.();
  };
  const undo = async () => { for (const was of msg?.undo ?? []) if (await send(setCloseoutStatus, { ids: was.ids.join(","), status: was.status }, "Back as it was.")) return; };
  const remove = async (ls: readonly LogLine[], after?: () => void) => {
    const mine = ls.filter(canEdit), rows = mine.flatMap((l) => l.rows);
    if (!rows.length || !(await confirm({ title: `Delete ${rows.length === 1 ? "this row" : some(rows.length, "row")}?`, confirm: "Delete", danger: true, body: <><p>{rows.length === 1 ? "It leaves" : "They leave"} the log. What the floor finished waits again under To log.</p><ul>{rows.slice(0, 8).map((r) => <li key={r.id}>{r.closeoutMo || r.product}, {formatDayShort(r.dateISO)}, {some(r.qty, "piece")}{r.soi ? `, ${r.soi}` : ""}</li>)}{rows.length > 8 && <li>and {some(rows.length - 8, "more row")}</li>}</ul></> }))) return;
    await send(deleteCloseoutEntries, { ids: rows.map((r) => r.id).join(",") }, `${some(rows.length, "row")} deleted.`, () => { if (mine.some((l) => String(l.id) === open)) setOpen(""); });
    after?.();
  };
  const actionsOf = (l: LogLine): MenuEntry[] => !canEdit(l) ? [] : [
    ...(isCancelledStatus(l.head.status) ? [] : [{ label: "Mark closed", icon: <Check size={16} />, onSelect: () => void finish([l]) }]),
    { label: l.rows.length > 1 ? `Edit its ${l.rows.length} rows` : "Edit", icon: <Pencil size={16} />, keys: "E", onSelect: () => setForm({ line: l, kind: "edit" }) },
    isCancelledStatus(l.head.status) ? { label: "Open again", icon: <RotateCcw size={16} />, onSelect: () => void moveTo([l], CLOSEOUT_OPEN_STATUS, "Open again.") } : { label: "Cancel it", icon: <Ban size={16} />, onSelect: () => setForm({ line: l, kind: "cancel" }) },
  ];
  const menu = (ls: LogLine[]): MenuEntry[] => {
    const one = ls.length === 1 ? ls[0] : null, mine = ls.filter(canEdit), out: MenuEntry[] = [];
    if (one) out.push({ label: "Open its notes and rows", icon: <FileText size={16} />, onSelect: () => setOpen(String(one.id)) }, ...actionsOf(one));
    else if (mine.some((l) => !isCancelledStatus(l.head.status))) out.push({ label: `Mark ${mine.filter((l) => !isCancelledStatus(l.head.status)).length} closed`, icon: <Check size={16} />, onSelect: () => void finish(mine) });
    if (mine.length) out.push("line", { label: one ? "Delete" : `Delete ${mine.length} lines`, icon: <Trash2 size={16} />, danger: true, keys: "Delete", onSelect: () => void remove(mine) });
    return out;
  };
  const { onShown, steps } = useSteps(at && String(at.id), setOpen);
  const { wrap, ticked } = useRowWork(lines, { current: at?.id ?? null, onOpen: (l) => setOpen(String(l.id)), onEdit: (l) => { if (canEdit(l)) setForm({ line: l, kind: "edit" }); }, onVoid: (ls) => void remove(ls), menu });

  const beside = at !== null, orders = (l: LogLine) => [...new Set(l.rows.map((r) => r.mo).filter((m): m is string => !!m))];
  const columns: Column<LogLine>[] = [
    { id: "mo", header: "BoM", value: (l) => orderWords(l.head.bom.boms.join(" / "), orders(l).join(", ")) || null, width: 190, pinned: true, cell: (l) => <span className="new-two"><RowKey id={l.id} />{l.id === at?.id && <RowMark is="current" />}{l.head.bom.boms.length > 0 && <b className="order-bom">{l.head.bom.boms.join(" / ")}</b>}<span className={l.head.bom.boms.length ? "hd-muted" : undefined}>{orders(l).length ? orders(l).map((mo, i) => <span key={mo}>{i > 0 && ", "}<Link href={dayHref(traceHref({ mo, line: resolveLine(l.head.line) }), d)}>{mo}</Link></span>) : <span className="hd-muted">No order named</span>}</span></span> },
    { id: "day", header: "Day", value: (l) => l.head.dateISO, kind: "date", width: 120, cell: daysOf },
    { id: "soi", header: "SOI", value: (l) => l.head.soi, width: 120, hidden: beside, cell: (l) => (l.head.soi ? <Link href={dayHref(orderHref({ soi: l.head.soi, line: resolveLine(l.head.line) }), d)}>{l.head.soi}</Link> : NONE) },
    { id: "product", header: "Component", value: (l) => l.head.product, width: 150, cell: (l) => <span className="new-two"><span>{l.head.product}</span>{l.rows.length > 1 && <span className="hd-muted">{l.rows.length} closings together</span>}{l.rows.some((r) => r.splitFromId !== null) && <span className="hd-muted">Split from another row</span>}</span> },
    { id: "qty", header: "Pieces", value: (l) => l.qty, kind: "number", width: 95, total: "sum", cell: (l) => <b>{formatFigure(l.qty)}</b> },
    { id: "number", header: "ERP number", value: (l) => l.head.closeoutMo || null, width: 190, cell: (l) => <span data-erp={l.id}><EditCell key={l.head.closeoutMo} label={`ERP number of ${orders(l)[0] ?? l.head.product} ${l.head.product}`} value={l.head.closeoutMo || null} check={notErp} disabled={!canEdit(l) || pending}
      onSave={async (v) => {
        // Enter keeps the hand in the cell; leaving it by a press does not
        const byEnter = !!document.activeElement?.closest(`[data-erp="${l.id}"]`), i = lines.findIndex((x) => x.id === l.id), after = lines.slice(i + 1).find((x) => canEdit(x) && !x.head.closeoutMo);
        const wrong = await send(setCloseoutMo, { ids: ids([l]).join(","), closeoutMo: erpNumber(v) }, `ERP number of ${l.head.product} saved.`);
        if (wrong) throw new Error(wrong);
        if (byEnter && after) setNext(after.id);
      }}>{l.head.closeoutMo || <span className="hd-muted">{canEdit(l) ? "Type the number" : "No number yet"}</span>}</EditCell></span> },
    { id: "status", header: "State", value: (l) => l.head.status, width: 200, cell: (l) => <span className="new-answers">{!isOpenStatus(l.head.status) && <Status tone={l.head.tone === "bad" ? "danger" : l.head.tone === "warn" ? "warning" : "neutral"}>{l.head.status}</Status>}{canEdit(l) && !isCancelledStatus(l.head.status) ? <Button icon={<Check size={16} aria-hidden />} disabled={pending} onClick={() => void finish([l])}>Mark closed</Button> : isOpenStatus(l.head.status) && "Waits to be closed"}</span> },
    { id: "notes", header: "Notes", value: (l) => reasonNotes(l.notes)[0]?.text ?? null, width: 300, hidden: beside, cell: (l) => {
      const [last, ...older] = reasonNotes(l.notes), typing = drafts[l.id] && <Status tone="warning">A note is not saved</Status>;
      return last || typing ? <span className="new-two">{typing}{last && <span className="new-one" dir="auto" title={last.text}>{last.blockedItem && <Badge tone="danger">{last.blockedItem}</Badge>} {last.text}</span>}{older.length > 0 && <span className="hd-muted">{formatFigure(older.length)} earlier</span>}</span> : NONE;
    } },
    { id: "by", header: "Logged by", value: (l) => [...new Set(l.rows.map((r) => r.by).filter(Boolean))].join(", ") || null, width: 120, hidden: beside },
  ];
  const { onShown: seen, shown } = useShown(lines, (l) => String(l.id)), excel = (list: LogLine[]) => downloadXlsx(list.flatMap((l) => l.rows).map((r) => ({ Date: formatDate(r.dateISO), SOI: r.soi ?? "", BoM: r.bom.boms.join(" / "), "FG code": r.fgCode, Component: r.product, "ERP number": r.closeoutMo, Order: r.mo ?? "", Pieces: r.qty, State: r.status, "Logged by": r.by ?? "", Notes: r.notes.map((n) => n.text).join("\n") })), "Closing log", "Closing log");
  const totals = closeoutItemTotals(all, [], product), reset = () => { setLine(""); setQ(""); setStatus(""); setProduct(""); };
  const period = scope.kind === "all" ? null : scope.kind === "day" ? { from: scope.iso, to: scope.iso } : { from: scope.from, to: scope.to }, narrowed = line || q.trim() || status || product;
  return (
    <>
      {dialog}{asks}
      <DataPage
        title="On the closing log"
        strip={<>
          <Strip label="Handover" views={<OrdersTabs here="handover" d={d} />} sub={<HandoverViews here="logged" counts={counts} mtr={mtr} />} line={<LineFilter value={line} onPick={setLine} />}
            filters={<>
              <Choice label="State" all="Every open row" value={status} onChange={setStatus} options={[{ value: "number", label: "No ERP number yet" }, ...statuses.map((s) => ({ value: s, label: s }))]} />
              <DateRange label="Logged from and to" value={period} onChange={(p) => go({ log: p ? (p.from === p.to ? p.from : `${p.from}..${p.to}`) : "" })} />
            </>}
            find={{ label: "Search in the log", placeholder: "BoM or order", value: q, onChange: setQ }} on={[line, q.trim(), status, product, period].filter(Boolean).length}
            onClear={() => { reset(); if (period) go({ log: "", lineOf: "", q: "", status: "", product: "" }); }}
            print={{ run: print, off: !lines.length }} excel={{ run: () => excel(shown()), off: !lines.length }} />
          {msg && <div className="new-says"><Notice tone={msg.ok ? "success" : "danger"}>{msg.text}{msg.undo && <> <Button disabled={pending} onClick={() => void undo()}>Undo</Button></>}</Notice></div>}
        </>}
        table={wrap(<DataTable
          toolbar={totals.length > 1 && <CountFilter label="Pieces by component" value={product ? [product] : []} onChange={(v) => setProduct(v.find((x) => x !== product) ?? "")} options={totals.map((t) => ({ value: t.product, label: t.product, count: t.qty }))} />}
          fill={!printing} full phone="cards" onOpen={phone ? (l) => setOpen(String(l.id)) : undefined} name="handover-log" label="On the closing log" noun={{ one: "line", other: "lines" }} columns={columns} rows={lines} rowKey={(l) => String(l.id)} openKey={at ? String(at.id) : null} onShown={(k) => { onShown(k); seen(k); }} rowTone={(l) => (l.head.tone === "bad" && !isCancelledStatus(l.head.status) ? "danger" : undefined)}
          bulk={PRODUCT_LINES.some((l) => can[l]) ? (chosen, clear) => <><Ticked rows={chosen} into={ticked} /><Sums items={[{ label: "Ticked", amounts: chosen.map((l) => ({ value: l.qty, unit: "pieces" })) }]} /><Button icon={<Check size={16} aria-hidden />} disabled={pending} onClick={() => void finish(chosen, clear)}>Mark closed</Button><Button variant="danger" icon={<Trash2 size={16} aria-hidden />} disabled={pending} onClick={() => void remove(chosen, clear)}>Delete</Button></> : undefined}
          empty={entries.length ? <Empty title="No row matches" action={narrowed ? <Button onClick={reset}>Clear the filters</Button> : undefined}>A cancelled row shows when its state is picked. A closed one is on the closed list.</Empty> : <Empty title={period ? "Nothing waits from these days" : "Nothing waits to be closed"} action={elsewhere ? <Button onClick={() => go({ log: "" })}>Show every day</Button> : undefined}>Rows come in from To log, and leave for the closed list once closed.</Empty>}
          note={<>{elsewhere > 0 && <><button type="button" className="new-link" onClick={() => go({ log: "" })}>{formatFigure(elsewhere)} more on other days</button>. </>}<span className="new-wide-only">Press a row for its notes, twice to edit it; the right button has the rest. {LOGGED_HOW.counts}</span></>} />)}
        panel={at ? <LogPanel key={at.id} line={at} steps={steps} draft={drafts[at.id] ?? null} onDraft={(x) => setDrafts((all) => { const { [at.id]: _, ...rest } = all; return x ? { ...rest, [at.id]: x } : rest; })} d={d} canEdit={canEdit(at)} busy={pending} send={send} actions={actionsOf(at)} onEditRow={(r) => setForm({ kind: "edit", line: { id: r.id, head: r, rows: [r], qty: r.qty, notes: r.notes } })} onRemove={(rows) => void remove([{ ...at, id: rows[0].id, head: rows[0], rows }])} onClose={() => setOpen("")} /> : undefined}
      />
      {form?.kind === "edit" && <EditForm line={form.line} knownSois={knownSois} send={send} onClose={() => setForm(null)} />}
      {form?.kind === "cancel" && <CancelForm line={form.line} send={send} onClose={() => setForm(null)} />}
    </>
  );
}
