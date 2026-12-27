"use client";

import dynamic from "next/dynamic";
import { useState, useTransition } from "react";
import { Ellipsis, Plus } from "lucide-react";
import { Button, CountFilter, DataTable, DateInput, Dialog, Empty, Field, Link, Menu, Notice, Progress, Select, Status, Textarea, TextInput, useToast, type Column, type MenuEntry } from "hadi-ui";
import { askWordsAction, endAskAction, reopenAskAction } from "@/app/orders/actions";
import { downloadXlsx } from "@/components/downloadXlsx";
import { Page } from "@/components/pages/Page";
import { QuietHead } from "@/components/pages/QuietHead";
import { useAddress } from "@/components/pages/useAddress";
import { ASK_DEPT, ASK_LIVE, ASK_STATE_LABEL, ASK_STATIONS, WORDS_MAX, type AskState } from "@/lib/domain/deptAsks";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { LINE_NAME, lineParam, type ProductLine } from "@/lib/domain/lines";
import { traceHref } from "@/lib/domain/links";
import type { PageDay } from "@/lib/domain/pageDay";
import type { Station } from "@/lib/domain/stationList";
import type { AskRow, Asks } from "@/lib/server/deptAsks";
import { useBoms } from "@/components/pages/strip/Choices";
import { LineFilter, Strip } from "@/components/pages/strip/Strip";
import { useShown } from "@/components/pages/strip/useShown";
import type { ToSend } from "./AskSend";
import { OrdersTabs } from "./OrdersTabs";

const AskForm = dynamic(() => import("./AskForm").then((m) => m.AskForm), { ssr: false });
const AskSend = dynamic(() => import("./AskSend").then((m) => m.AskSend), { ssr: false });

const TONE: Record<AskState, "danger" | "warning" | "success" | "info" | "unknown"> = { open: "info", today: "info", paper: "warning", missed: "danger", past: "danger", gone: "unknown", done: "success", cancelled: "unknown", again: "unknown" };
const LOST = "Not saved: check your connection, refresh the page and look before trying again.";
const SHOWS = [["", "Waiting"], ["ended", "Ended"]] as const;
type Open = { as: "again" | "send" | "cancel"; row: AskRow } | { as: "words" } | null;

/** Orders › Asked for (#1345): what the departments were asked for and by which day, what came of it since, and what is
 *  to be asked again. The papers close it (R032); a plain sentence is closed by hand. */
export function AskedPage({ asks, next, lines, canAsk, d }: { asks: Asks; next: string; d: PageDay; lines: readonly ProductLine[]; canAsk: boolean }) {
  const [lineRaw, setLine] = useAddress("line"), [show, setShow] = useAddress("show"), [open, setOpen] = useState<Open>(null), [saving, start] = useTransition(), toast = useToast();
  const named = lineParam(lineRaw), line = named && lines.includes(named) ? named : null, ended = show === "ended", ofLine = asks.rows.filter((r) => !line || r.line === line), bom = useBoms(ofLine.filter((r) => ASK_LIVE.has(r.state) !== ended)), mine = ofLine.filter(bom.holds);
  const live = mine.filter((r) => ASK_LIVE.has(r.state)), rows = ended ? mine.filter((r) => !ASK_LIVE.has(r.state)) : live, close = () => setOpen(null), clear = () => { setLine(""); bom.clear(); };
  const run = (what: () => Promise<{ ok: boolean; error?: string }>, says: string) => start(async () => { const r = await what().catch(() => ({ ok: false, error: LOST })); toast(r.ok ? says : r.error ?? LOST); });
  const menu = (r: AskRow): MenuEntry[] => [
    { label: "Pass it on", onSelect: () => setOpen({ as: "send", row: r }) },
    ...(canAsk && ASK_LIVE.has(r.state) ? [
      ...(r.qty === null ? [{ label: "It is done", disabled: saving, onSelect: () => run(() => endAskAction({ id: r.id, as: "done", reason: "" }), "Done") }] : r.state === "gone" ? [] : [{ label: "Ask again", onSelect: () => setOpen({ as: "again", row: r }) }]),
      "line" as const, { label: "Cancel it", danger: true, onSelect: () => setOpen({ as: "cancel", row: r }) },
    ] : []),
    ...(canAsk && (r.state === "cancelled" || (r.state === "done" && r.qty === null)) ? [{ label: "Follow it again", disabled: saving, onSelect: () => run(() => reopenAskAction({ id: r.id }), "Followed again") }] : []),
  ];
  const columns: Column<AskRow>[] = [
    { id: "bom", header: "BoM", value: (r) => r.bom || r.mo || null, width: 175, pinned: true, cell: (r) => (r.mo || r.bom ? <span className="new-two"><Link href={traceHref({ ...(r.mo ? { mo: r.mo } : { bom: r.bom }), line: r.line })}><b>{r.bom || r.mo}</b></Link>{r.bom && r.mo && <span className="hd-muted">{r.mo}</span>}</span> : <span className="hd-muted">No order</span>) },
    { id: "to", header: "Department", value: (r) => r.to || null, width: 130, cell: (r) => <span className="new-two"><span>{r.to || "–"}</span>{lines.length > 1 && !line && <span className="hd-muted">{LINE_NAME[r.line]}</span>}</span> },
    { id: "what", header: "Asked for", value: (r) => r.what, width: 230, cell: (r) => <span dir="auto" className="ask-what">{r.what}</span> },
    { id: "due", header: "Needed by", value: (r) => r.due, kind: "date", width: 105, cell: (r) => formatDayShort(r.due) },
    { id: "came", header: "Came since", value: (r) => r.came, width: 165, cell: (r) => (r.qty === null ? <span className="hd-muted">Closed by hand</span> : r.came === null ? "–" : <Progress value={r.came} of={r.qty} label={`Came since of ${r.what}`} tone={r.state === "missed" ? "danger" : r.state === "done" ? "success" : undefined} words={`${formatFigure(r.came)} of ${formatFigure(r.qty)}`} />) },
    { id: "state", header: "How it stands", value: (r) => ASK_STATE_LABEL[r.state], width: 215, cell: (r) => <span className="new-two"><Status tone={TONE[r.state]}>{ASK_STATE_LABEL[r.state]}</Status>{r.beside && <span className="hd-muted" dir="auto">{r.beside}</span>}</span> },
    { id: "asked", header: "Asked", value: (r) => r.at.slice(0, 10), kind: "date", width: 95, hidden: true, cell: (r) => formatDayShort(r.at.slice(0, 10)) },
    { id: "act", header: "Do", sortable: false, filterable: false, value: () => null, width: 150, cell: (r) => <span className="ask-act">
      {canAsk && ASK_LIVE.has(r.state) && r.qty !== null && r.state !== "gone" ? <Button variant={r.state === "missed" ? "main" : undefined} onClick={() => setOpen({ as: "again", row: r })}>Ask again</Button> : canAsk && ASK_LIVE.has(r.state) && r.qty === null ? <Button busy={saving} onClick={() => run(() => endAskAction({ id: r.id, as: "done", reason: "" }), "Done")}>It is done</Button> : null}
      <Menu align="end" trigger={<Button variant="quiet" icon={<Ellipsis size={18} aria-hidden />} aria-label={`More for ${r.what}`} />} items={menu(r)} />
    </span> },
  ];
  const { onShown, shown } = useShown(rows, (r) => String(r.id)), excel = () => void downloadXlsx(shown().map((r) => ({ BoM: r.bom, Order: r.mo, Line: LINE_NAME[r.line], Department: r.to, "Asked for": r.what, "Needed by": r.due, Asked: r.qty ?? "", "Came since": r.came ?? "", Short: r.short ?? "", "How it stands": ASK_STATE_LABEL[r.state], Note: r.beside })), `Asked for ${asks.today}`, "Asked for");
  const sendOf = (r: AskRow): ToSend => ({ ...r, day: asks.today, papersTo: asks.papersTo, done: r.now?.done ?? null, need: r.now?.need ?? null });
  return (
    <Page>
      <QuietHead>What was asked of the departments, and did it come?</QuietHead>
      <Strip label="Orders" views={<OrdersTabs here="asked" d={d} />} line={<LineFilter value={line ?? ""} lines={lines} onPick={(l) => { setLine(l); bom.clear(); }} />} filters={bom.pick}
        on={(line ? 1 : 0) + (bom.boms.length ? 1 : 0)} onClear={clear}
        actions={canAsk ? <Button icon={<Plus size={16} aria-hidden />} onClick={() => setOpen({ as: "words" })}>Write a request</Button> : undefined} excel={{ run: excel, off: !rows.length }} />
      <div className="new-today">
        <DataTable onShown={onShown} toolbar={<CountFilter label="Which requests" value={[ended ? "ended" : "waiting"]} onChange={(v) => { const to = v.find((x) => x !== (ended ? "ended" : "waiting")); if (to) setShow(to === "ended" ? "ended" : ""); }} options={SHOWS.map(([value, label]) => ({ value: value || "waiting", label, count: value ? mine.length - live.length : live.length }))} />}
          key={ended ? "ended" : "waiting"} label={ended ? "Requests that ended" : "Requests that wait"} name="orders-asked" zoom={false} pageSize={50} phone="cards" noun={{ one: "request", other: "requests" }} columns={columns} rows={rows} rowKey={(r) => String(r.id)} rowTone={(r) => (r.state === "missed" || r.state === "past" ? "danger" : undefined)}
          empty={line || bom.boms.length ? <Empty title="No request matches these filters" action={<Button onClick={clear}>Clear the filters</Button>} /> : <Empty title={ended ? "No request ended yet" : "Nothing waits for a department"}>{ended ? "One stands here once its papers came, or it was cancelled." : "Press Ask for it on a row of By station, or beside an order. It shows here until its papers are in."}</Empty>} />
        {asks.papersTo && <p className="hd-muted new-foot">Papers to {formatDayShort(asks.papersTo)}. A request closes by itself once they show it.</p>}
      </div>
      {open?.as === "again" && <AskForm line={open.row.line} mo={open.row.mo} bom={open.row.bom} month={open.row.month} at={open.row.station && { part: open.row.partKey, station: open.row.station }} onClose={close} />}
      {open?.as === "send" && <AskSend of={sendOf(open.row)} onClose={close} />}
      {open?.as === "cancel" && <CancelAsk row={open.row} onClose={close} />}
      {open?.as === "words" && <WriteAsk next={next} today={asks.today} lines={lines} line={line} onClose={close} onSent={(row) => setOpen({ as: "send", row })} />}
    </Page>
  );
}

function CancelAsk({ row, onClose }: { row: AskRow; onClose: () => void }) {
  const [reason, setReason] = useState(""), [error, setError] = useState(""), [saving, start] = useTransition(), toast = useToast();
  const save = () => start(async () => {
    const r = await endAskAction({ id: row.id, as: "cancelled", reason }).catch(() => ({ ok: false as const, error: LOST }));
    if (r.ok) { toast("Cancelled. It stands under Ended."); onClose(); } else setError(r.error);
  });
  return (
    <Dialog open onClose={onClose} dirty={!!reason.trim()} title={`Cancel ${row.what}?`} actions={<><Button disabled={saving} onClick={onClose}>Keep it</Button><Button variant="danger" busy={saving} onClick={save}>Cancel the request</Button></>}>
      <Field label="Why" optional><TextInput dir="auto" maxLength={200} value={reason} disabled={saving} onChange={(e) => setReason(e.target.value)} /></Field>
      {error && <Notice tone="danger">{error}</Notice>}
    </Dialog>
  );
}

/** A plain sentence with a day, about an order or for a department. */
function WriteAsk({ next, today, lines, line, onClose, onSent }: { next: string; today: string; lines: readonly ProductLine[]; line: ProductLine | null; onClose: () => void; onSent: (row: AskRow) => void }) {
  const [of, setOf] = useState<ProductLine>(line ?? lines[0]), [mo, setMo] = useState(""), [station, setStation] = useState<Station | "">(""), [words, setWords] = useState(""), [due, setDue] = useState(next), [error, setError] = useState(""), [saving, start] = useTransition();
  const save = () => start(async () => {
    setError("");
    const r = await askWordsAction({ line: of, mo, station: station || null, words, due }).catch(() => ({ ok: false as const, error: LOST }));
    if (!r.ok) { setError(r.error); return; }
    onSent({ id: r.data.id, line: of, mo: r.data.mo, bom: r.data.bom, station: station || null, to: station ? ASK_DEPT[station] : "", part: "", partKey: "", month: "", qty: null, words, what: words.trim(), askedOn: today, due, state: "open", says: "", beside: "", came: null, short: null, now: null, reached: null, by: null, at: "", againOf: null, message: r.data.message });
  });
  return (
    <Dialog open onClose={onClose} dirty={!!words.trim() || !!mo.trim()} title="Write a request" actions={<><Button disabled={saving} onClick={onClose}>Cancel</Button><Button variant="main" busy={saving} onClick={save}>Keep it</Button></>}>
      <form className="ask-form" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <div data-whole=""><Field label="What is needed"><Textarea dir="auto" rows={3} maxLength={WORDS_MAX} value={words} disabled={saving} onChange={(e) => setWords(e.target.value)} /></Field></div>
        <Field label="Department" hint="It, or a BoM"><Select value={station} disabled={saving} onChange={(e) => setStation(e.target.value as Station | "")} options={[{ value: "", label: "None" }, ...ASK_STATIONS.map((s) => ({ value: s, label: ASK_DEPT[s] }))]} /></Field>
        <Field label="BoM or order" optional><TextInput maxLength={80} value={mo} disabled={saving} onChange={(e) => setMo(e.target.value)} /></Field>
        {lines.length > 1 && <Field label="Line"><Select value={of} disabled={saving} onChange={(e) => setOf(e.target.value as ProductLine)} options={lines.map((l) => ({ value: l, label: LINE_NAME[l] }))} /></Field>}
        <Field label="By the end of"><DateInput label="By the end of" value={due} onChange={(v) => setDue(v ?? next)} /></Field>
        {error && <div data-whole=""><Notice tone="danger">{error}</Notice></div>}
      </form>
    </Dialog>
  );
}
