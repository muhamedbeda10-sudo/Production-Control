"use client";

import { LINE_NAME, lineParam } from "@/lib/domain/lines";
import { useMemo } from "react";
import { Button, CountFilter, DataTable, Empty, Facts, Link, SidePanel, Status, type Column } from "hadi-ui";
import { DataPage } from "hadi-ui/templates";
import { downloadXlsx } from "@/components/downloadXlsx";
import { ReasonForAll } from "@/components/pages/ReasonForAll";
import { useAddress } from "@/components/pages/useAddress";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import type { LateWord } from "@/lib/domain/stationList";
import { traceHref } from "@/lib/domain/links";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import { DELAY_STATES, notedOrders, type DelayRow, type DelayState, type NotedOrder } from "@/lib/tracking/delays";
import { DrawnFirst } from "@/components/pages/DrawnFirst";
import { Lanes, type Lane } from "@/components/pages/Lanes";
import { useSteps, type Steps } from "@/components/pages/useSteps";
import { LineFilter, Strip } from "@/components/pages/strip/Strip";
import { useShown } from "@/components/pages/strip/useShown";
import { OrdersInside, OrdersTabs } from "@/components/pages/orders/OrdersTabs";

const NONE = "–";
/** Where a delay stands now, in the page's words. */
const WORD: Record<DelayState, string> = { Open: "Still late", Recovered: "Back on time", Closed: "Finished", "Not on the plans": "Not on the plans" };
const shortDay = (iso: string | null) => (iso ? formatDayShort(iso) : NONE);
const days = (n: number) => `${formatFigure(Math.abs(n))} ${Math.abs(n) === 1 ? "day" : "days"}`;
const lateWords = (n: number | null) => (n === null ? NONE : n > 0 ? `${days(n)} late` : n === 0 ? "On the day" : `${days(n)} early`);
const whyOf = (o: NotedOrder) => o.now.reasonNow || (o.now.state === "Open" ? "No reason yet" : null);
/** What names the order: its BoM, a panel's or a box's FG. */
const codeOf = (r: DelayRow) => r.bom || r.fg || r.product;
/** The Excel file keeps its own columns: the order, its line, its FG, then the rest. */
const inFile = (cols: Column<NotedOrder>[]) => { const at = (c: Column<NotedOrder>) => { const i = ["mo", "line", "fg"].indexOf(c.id); return i < 0 ? 3 : i; }; return [...cols].sort((a, b) => at(a) - at(b)); };
const lineOf = (r: DelayRow) => (r.line ? LINE_NAME[r.line] : r.planLine);

/** The delay record (ADR 0134): a row for each order ever noted late or late now, on the three lines, with what stands
 *  today; its notes, every one of them, open beside it. Shows only: `lib/tracking/delays.ts` makes the rows. */
export function DelayRecord({ rows, asOf, d, canNote }: { rows: DelayRow[]; /** The newest recorded day: where each order stands is read on it. */ asOf: string | null; d: PageDay; canNote: boolean }) {
  const [at, setAt] = useAddress("state"), [find, setFind] = useAddress("find"), [open, show] = useAddress("order");
  const state = DELAY_STATES.find((s) => s === at) ?? "Open";
  const [lineRaw, setLine] = useAddress("line"), line = lineParam(lineRaw) ?? "";
  const orders = useMemo(() => notedOrders(rows, find).filter((o) => !line || o.now.line === line), [rows, find, line]);
  const shown = useMemo(() => orders.filter((o) => o.now.state === state), [orders, state]);
  const picked = open ? orders.find((o) => o.now.moKey === open) : undefined;
  const { onShown, steps } = useSteps(picked && open, show), { onShown: seen, shown: inView } = useShown(shown, (o) => o.now.moKey);
  const hrefOf = (r: DelayRow) => dayHref(traceHref({ mo: r.mo, ...(r.line ? { line: r.line } : {}) }), d);
  const notes = rows.filter((r) => r.noteId !== null && (!line || r.line === line)).length;
  const why = new Map<string, NotedOrder[]>();
  for (const o of shown) { const w = whyOf(o) ?? "No reason written"; why.set(w, [...(why.get(w) ?? []), o]); }
  const lanes: Lane[] = [...why].sort((a, b) => Number(a[0].startsWith("No reason")) - Number(b[0].startsWith("No reason")) || b[1].length - a[1].length).map(([w, os]) => ({ key: w, title: w, cards: os.map((o) => ({
    key: o.now.moKey, bom: codeOf(o.now), mo: o.now.mo || o.now.moKey, line: o.now.line ?? undefined, press: () => show(o.now.moKey), n: Math.abs(o.now.lateDue ?? 0), word: o.now.lateDue === null ? "no due day" : `${Math.abs(o.now.lateDue) === 1 ? "day" : "days"} ${o.now.lateDue < 0 ? "early" : "late"}`,
    tone: o.now.state === "Open" ? "bad" as const : o.now.state === "Not on the plans" ? "rest" as const : "ok" as const, says: [o.now.planNow && `Last note: ${o.now.planNow}`, o.notes.length ? `${formatFigure(o.notes.length)} ${o.notes.length === 1 ? "note" : "notes"}` : ""].filter(Boolean).join(", ") || undefined })) }));
  const states = <CountFilter label="Where the order stands" value={[state]} onChange={(v) => { const next = DELAY_STATES.find((s) => s !== state && v.includes(s)); if (next) { setAt(next); show(""); } }}
    options={DELAY_STATES.map((s) => ({ value: s, label: WORD[s], count: orders.filter((o) => o.now.state === s).length })).filter((s) => s.count || s.value === state)} />;
  const none = find.trim() ? <Empty title={`No order here matches "${find.trim()}"`} action={<Button onClick={() => setFind("")}>Clear the search</Button>}>The counts above say where it is found.</Empty> : line ? <Empty title={`No order of ${LINE_NAME[line]} here`} action={<Button onClick={() => setLine("")}>All lines</Button>}>Another line may have some.</Empty> : <Empty title="No order here">Nothing noted stands like this now.</Empty>;
  return (
    <DataPage
      title="Delay record"
      strip={<Strip label="Orders" views={<OrdersTabs here="delays" d={d} />} sub={<OrdersInside here="delays" d={d} />} line={<LineFilter value={line} onPick={setLine} />} on={(line ? 1 : 0) + (find.trim() ? 1 : 0)} onClear={() => { setLine(""); setFind(""); }}
        find={{ label: "Search in the delay record", placeholder: "BoM, order or words", value: find, onChange: setFind }}
        excel={{ run: () => downloadXlsx(inView().map((o) => Object.fromEntries(inFile(columnsOf(state)).map((c) => (c.id === "fg" ? ["FG", o.now.fg || o.now.product] : [c.header, c.value(o) ?? ""])))), `Delay record ${WORD[state]} ${d.day}`, "Delay record"), off: !shown.length }} />}
      table={<DrawnFirst name="orders.delays" question="Why were orders late?" drawing={<><div className="drawn-pick">{states}</div>{shown.length ? <Lanes label="Late orders by their reason" lanes={lanes} /> : none}</>} table={<div className="new-list">
        <DataTable key={state} fill full phone="cards" name="orders-delay-record" label={`Delay record, ${WORD[state]}`} noun={{ one: "order", other: "orders" }}
          columns={columnsOf(state)} rows={shown} rowKey={(o) => o.now.moKey} onOpen={(o) => show(o.now.moKey)} openKey={open} onShown={(k) => { onShown(k); seen(k); }}
          toolbar={states}
          bulk={canNote && state === "Open" ? (picked, clear) => <ReasonForAll day={d.day} rows={picked.map(lateRow)} done={clear} /> : undefined}
          empty={none}
          note={<>{line ? LINE_NAME[line] : "The three lines"}, {formatFigure(notes)} notes in all; press an order for its own. The latest first.{asOf ? ` Where each order stands is as of ${formatDayShort(asOf)}.` : ""}</>} />
      </div>} />}
      panel={picked && <OrderNotes order={picked} href={hrefOf(picked.now)} noteOn={canNote ? d.day : null} steps={steps} onClose={() => show("")} />}
    />
  );
}

/** An order of the record as the reason's own form names it: only one still late takes a reason. */
const lateRow = ({ now }: NotedOrder): { mo: string; late: LateWord | null } => ({ mo: now.mo, late: now.state === "Open" ? { moKey: now.moKey, daysLate: now.lateDue ?? 0, reason: null, words: "" } : null });

function columnsOf(state: DelayState): Column<NotedOrder>[] {
  const done: Column<NotedOrder>[] = state === "Closed" ? [{ id: "finished", header: "Finished", value: (o) => o.now.finished, kind: "date", width: 110, cell: (o) => shortDay(o.now.finished) }] : [];
  return [
    { id: "fg", header: "BoM", value: (o) => codeOf(o.now), width: 170, pinned: true, cell: (o) => <b className="order-bom">{codeOf(o.now) || o.now.mo || o.now.moKey}</b> },
    { id: "mo", header: "Order", value: (o) => o.now.mo || o.now.moKey, width: 160, cell: (o) => <span className="hd-muted">{o.now.mo || o.now.moKey}</span> },
    { id: "line", header: "Line", value: (o) => lineOf(o.now), width: 105 },
    { id: "due", header: "Due", value: (o) => o.now.due, kind: "date", width: 75, cell: (o) => shortDay(o.now.due) },
    ...done,
    { id: "late", header: "Days late", value: (o) => o.now.lateDue, width: 112, cell: (o) => (o.now.state === "Open" ? <Status tone="danger">{lateWords(o.now.lateDue)}</Status> : lateWords(o.now.lateDue)) },
    { id: "why", header: "Why late", value: whyOf, width: 135, cell: (o) => o.now.reasonNow || <span className="hd-muted">{whyOf(o) ?? NONE}</span> },
    { id: "plan", header: "The plan", value: (o) => o.now.planNow, width: 160, cell: (o) => o.now.planNow || NONE },
    { id: "notes", header: "Notes", value: (o) => o.notes.length, kind: "number", width: 75, cell: (o) => (o.notes.length ? formatFigure(o.notes.length) : NONE) },
  ];
}

/** One order's own history: each of its notes as it was written, the newest first. */
function OrderNotes({ order: { now, notes }, href, noteOn, steps, onClose }: { order: NotedOrder; href: string; /** The day a reason is written on; null when none is taken. */ noteOn: string | null; steps: Steps; onClose: () => void }) {
  return (
    <SidePanel panelKey={now.moKey} steps={steps} title={codeOf(now) || now.mo || now.moKey} sub={[codeOf(now) ? now.mo || now.moKey : "", now.soi].filter(Boolean).join(", ")} onClose={onClose}
      actions={now.mo ? <Link href={href}>Open the order</Link> : undefined}>
      <Facts items={[
        { label: "Now", value: WORD[now.state] },
        { label: "Due", value: shortDay(now.due) },
        ...(now.finished ? [{ label: "Finished", value: shortDay(now.finished) }] : []),
        { label: "Against its due day", value: lateWords(now.lateDue) },
      ]} />
      {noteOn && now.state === "Open" && <div className="new-picks"><ReasonForAll key={now.moKey} day={noteOn} rows={[lateRow({ now, notes })]} done={() => {}} /></div>}
      {!notes.length && <Empty title="No note yet">{noteOn ? "Pick why it is late above." : "A reason is written on the newest recorded day."}</Empty>}
      {notes.map((n) => (
        <section key={n.id} aria-label={`Note ${n.revision}`}>
          <h3>{shortDay(n.noted)}</h3>
          <Facts items={[
            { label: "Why", value: n.reason || NONE },
            { label: "The plan", value: n.action || NONE },
            { label: "Expected", value: `${shortDay(n.expected)}${n.before && n.expected && n.before !== n.expected ? `, was ${formatDayShort(n.before)}` : ""}` },
            { label: "Written by", value: n.by || NONE },
          ]} />
        </section>
      ))}
    </SidePanel>
  );
}
