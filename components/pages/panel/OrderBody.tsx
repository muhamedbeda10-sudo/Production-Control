"use client";

import dynamic from "next/dynamic";
import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button, Link, Loading, Notice } from "hadi-ui";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { ordersHref, partsMapHref, planHref, traceHref } from "@/lib/domain/links";
import { LINE_NAME } from "@/lib/domain/lines";
import type { OrderPanel } from "@/lib/server/panel/order";
import type { OrderFinish } from "@/lib/server/orderPage";
import { DONE_LABEL, plural, type NeedRow, type NeedStage } from "@/lib/tracking/orderNeeds";
import { endWords, holdOf, pushOf, stagesOf, STATION_OF, type Tone } from "@/lib/tracking/panelSays";
import { endSays, expectedSays } from "@/lib/domain/orderEnd";
import type { Expected } from "@/lib/tracking/orderSays";
import { Card, LyingRows, Named, Ring, Row, StationGrid, type GridRow } from "./draw";
import { PushCard } from "./PushCard";
import { panelLeave } from "./lookStore";
import { panelsChanged, usePanelRead } from "./usePanelRead";

const wait = () => <Loading rows={4} />;
const OrderPapers = dynamic(() => import("@/components/pages/OrderRecords").then((m) => m.OrderPapers), { ssr: false, loading: wait });
const OrdersOfIt = dynamic(() => import("@/components/pages/OrderRecords").then((m) => m.OrdersOfIt), { ssr: false, loading: wait });
const PlanRows = dynamic(() => import("@/components/pages/OrderRecords").then((m) => m.PlanRows), { ssr: false, loading: wait });
const ClosingRows = dynamic(() => import("@/components/pages/OrderRecords").then((m) => m.ClosingRows), { ssr: false, loading: wait });
const OrderHistory = dynamic(() => import("@/components/pages/OrderRecords").then((m) => m.OrderHistory), { ssr: false, loading: wait });
const LateNote = dynamic(() => import("@/components/pages/LateNote").then((m) => m.LateNote), { ssr: false, loading: wait });
const AskForm = dynamic(() => import("@/components/pages/orders/AskForm").then((m) => m.AskForm), { ssr: false });
const MendForm = dynamic(() => import("./MendForm").then((m) => m.MendForm), { ssr: false, loading: wait });
const BomTreeView = dynamic(() => import("@/components/pages/tree/BomTreeView").then((m) => m.BomTreeView), { ssr: false, loading: wait });
const DaysView = dynamic(() => import("./DaysView").then((m) => m.DaysView), { ssr: false, loading: wait });
const ShareView = dynamic(() => import("./ShareView").then((m) => m.ShareView), { ssr: false, loading: wait });

/** What a paper did on the order; one that finished no whole unit says its pieces. */
const didSay = (p: { qty: number | null; pieces?: number | null; item?: string; partsNo?: string }) => `${!p.partsNo && !p.qty && p.pieces ? `${formatFigure(p.pieces)} ${p.pieces === 1 ? "piece" : "pieces"} of ${p.item || "it"}` : `${formatFigure((p.partsNo ? p.pieces ?? p.qty : p.qty) ?? 0)} ${p.item || "units"}`}${p.partsNo ? `, part ${p.partsNo}` : ""}`;
const COLUMN: Record<NeedStage, string> = { Cut: "Cut", Press: "Press", Bend: "Bend", Weld: "Weld", Blast: "Blast", Paint: "Paint", Delivered: "MTR" };
export const gridRowsOf = (rows: readonly NeedRow[], stages: readonly NeedStage[]): GridRow[] => rows.filter((r) => r.stages.length).map((r) => ({ key: r.key, name: r.name, need: r.need, cells: stages.map((s) => { const x = r.stages.find((y) => y.stage === s); return x ? Math.min(x.done, r.need) : null; }), hold: r.holds && r.holds !== "Delivered" ? stages.indexOf(r.holds) : null }));
export const columnsOf = (stages: readonly NeedStage[]) => stages.map((s) => COLUMN[s]);
export const leftTone = (r: Pick<NeedRow, "left" | "need">): Tone => (r.left <= 0 ? "ok" : r.left >= r.need * 0.8 ? "bad" : "mid");

type View = "" | "papers" | "orders" | "plan" | "closing" | "history" | "reason" | "days" | "share" | "tree";
/** The view an address opens the order on: the words its full page takes. */
const viewOf = (href: string): View => { const q = new URL(href, "http://app").searchParams, side = q.get("side"), show = q.get("show"); return q.get("as") === "tree" ? "tree" : side === "reason" || side === "history" ? side : show === "papers" || show === "plan" || show === "closing" || show === "orders" ? show : ""; };

/** An order, or a BoM's orders, beside the page: what to push and whom to call, how far it is, every part at every
 *  station with the one that holds it in red, when it ends and what happened last. Its records open in its place. */
export function OrderBody({ feed, href, frame }: { feed: OrderPanel; href: string; frame: (title: string, sub: ReactNode, foot: ReactNode, body: ReactNode) => ReactNode }) {
  const { page, line, day, can } = feed, { one, figures: f, papers } = page, router = useRouter();
  const [view, setView] = useState<View>(() => viewOf(href)), [mend, setMend] = useState<{ row: NeedRow; stage: NeedStage } | null>(null);
  const [asking, setAsking] = useState(false), [openedBy, setOpenedBy] = useState(href);
  if (openedBy !== href) { setOpenedBy(href); setView(viewOf(href)); setMend(null); setAsking(false); }
  const ends = usePanelRead<{ finish: OrderFinish | null }>(page.finish || f.left <= 0 ? null : href, "finish"), finish = page.finish ?? ends.data?.finish ?? null;
  const row = page.scope === "mo" && one?.rows.length === 1 ? one.rows[0] : null, late = page.scope === "mo" ? page.late[page.name.toUpperCase()] : undefined;
  const needs = one?.needs ?? [], stages = stagesOf(needs), hold = f.left > 0 ? holdOf(needs, row) : null, toDo = hold ? hold.row.need - (hold.row.stages.find((s) => s.stage === hold.stage)?.done ?? 0) : 0, push = pushOf(needs, f, row, !!late), making = needs.filter((r) => r.stages.length);
  const d: PageDay = { day, shift: "full", newest: "", today: "", days: [] }, at = (to: { mo?: string; bom?: string }) => { const q = new URL(href, "http://app").searchParams.get("day"), link = traceHref({ ...to, line }); return q ? dayHref(link, d) : link; };
  const go = (v: View) => panelLeave(() => { setMend(null); setView(v === view ? "" : v); }), done = () => { panelsChanged(); router.refresh(); };
  const live = papers.filter((p) => p.kind === "paper" && (p.qty > 0 || !!p.pieces)).slice(0, 5), short = page.name.replace(/^.*\/MO\//, "");
  const sub = <>{[page.scope === "mo" && page.bom && short, LINE_NAME[line], row?.kva && line === "TR" ? `${row.kva} kVA` : row?.kva, `${formatFigure(f.ordered)} ${f.ordered === 1 ? "unit" : "units"}`].filter(Boolean).join(", ")}{page.scope === "mo" && page.bom && <>, <Link href={at({ bom: page.bom })}>every order of this BoM</Link></>}{row?.months.map((m) => <span key={m}>, <Link href={dayHref(planHref(line, m), d)}>the plan of {m}</Link></span>)}{row?.soi && `, ${row.soi}`}, {formatDayShort(day)}</>;
  const button = (v: View, label: string) => <Button key={v} aria-pressed={view === v} onClick={() => go(v)}>{label}</Button>;
  const foot = <>
    {button("tree", "Tree")}
    {hold && <Link className="hd-btn" href={dayHref(`${ordersHref("station", line)}&at=${STATION_OF[hold.stage]}`, d)}>All that waits with it</Link>}
    {late && can.note && button("reason", page.notes.length ? "Why it is late" : "Write why it is late")}
    {one && f.left > 0 && button("share", "Picture to send")}{page.scope === "mo" && one && button("days", "Day by day")}{button("papers", "Papers")}
    {page.scope === "bom" && one && button("orders", "Its orders")}{page.planRows.length > 0 && button("plan", "Plan rows")}{page.closing.length > 0 && button("closing", "Closing rows")}
    {can.map && page.bom && <Link className="hd-btn" href={partsMapHref(line, page.bom)}>Parts map</Link>}{page.scope === "mo" && button("history", "History")}
  </>;

  const grid = making.length > 0 && <Card title="Every part at every station" note={`units out of ${formatFigure(f.ordered)}`}>
    <StationGrid of={f.ordered} columns={columnsOf(stages)} rows={gridRowsOf(needs, stages)} main={hold?.row.key ?? null}
      onCell={can.record && page.scope === "mo" ? (r, i) => { const need = needs.find((n) => n.key === r.key); if (need) panelLeave(() => { setView(""); setMend({ row: need, stage: stages[i] }); }); } : undefined} />
    {can.record && page.scope === "mo" && hold && !mend && <p className="thing-note">Press a red cell to record what was made there.</p>}
  </Card>;
  const records: Partial<Record<View, ReactNode>> = {
    papers: <OrderPapers rows={papers} name={page.name} ofMany={page.scope === "bom"} line={line} hrefOf={at} />,
    orders: one && <OrdersOfIt one={one} late={page.late} line={line} hrefOf={at} />,
    plan: <PlanRows rows={page.planRows} name={page.name} />, closing: <ClosingRows rows={page.closing} name={page.name} />, history: <OrderHistory mo={page.name} />,
    tree: <BomTreeView line={line} {...(page.scope === "mo" ? { mo: page.name } : { bom: page.name })} day={day} canMap={can.map} onChanged={done} />,
    days: <DaysView href={href} line={line} needs={needs} ordered={f.ordered} />,
    share: <ShareView content={{ to: push.call, day, title: push.title, big: hold ? { n: toDo, words: `${plural(hold.row.name, toDo)} still to be ${DONE_LABEL[hold.stage]}` } : null, about: [`Order ${short}`, [row?.kva && line === "TR" ? `${row.kva} kVA` : row?.kva, page.bom].filter(Boolean).join(", ")], late: late ? `${formatFigure(late.daysLate)} ${late.daysLate === 1 ? "day" : "days"} late` : null, due: row?.due ?? null, columns: columnsOf(stages), rows: gridRowsOf(needs, stages) }} />,
    reason: late && can.note ? <Card title={`Why is ${short} late?`}><LateNote day={day} of={{ mo: page.name, moKey: late.moKey, reason: page.notes[0]?.reason ?? "", action: page.notes[0]?.action ?? "", expected: page.notes[0]?.expected ?? null, expectedTyped: !!page.notes[0]?.expected }} done={() => { setView(""); done(); }} /></Card>
      : <Notice tone="info">{late ? "It is late, and the reason is written on a recorded day by who may write it." : "It is not late on this day, so it needs no reason."}</Notice>,
  };

  return frame(page.bom || short, sub, foot, <>
    {one && <PushCard push={push} more={can.ask && row && hold && <Button variant="main" onClick={() => setAsking(true)}>Ask for it</Button>} />}
    {asking && row && <AskForm line={line} mo={row.mo} bom={row.bom} month={row.months[0] ?? ""} at={hold && { part: hold.row.key, station: STATION_OF[hold.stage] }} onClose={() => setAsking(false)} />}
    {view ? <>{records[view]}<div><Button variant="quiet" onClick={() => go("")}>Back to the order</Button></div></> : <>
      {mend && row && <><MendForm key={`${mend.row.key}|${mend.stage}`} mo={row.mo} bom={row.bom} line={line} day={day} row={mend.row} stage={mend.stage} onClose={() => panelLeave(() => setMend(null))} onSaved={() => { setMend(null); done(); }} />{grid}</>}
      {!mend && one && <>
        <Row kind="three">
          <Card title="Whole units" center><Ring value={f.finished} of={f.ordered} /></Card>
          <When late={late?.daysLate ?? null} due={row?.due ?? null} finish={finish} left={f.left} reading={!finish && f.left > 0 && !ends.error} reason={page.notes[0]?.reason ?? null} />
          <Card title="Units still to finish"><LyingRows rows={making.slice(0, 6).map((r) => ({ key: r.key, label: r.name, n: r.left, tone: leftTone(r) }))} /></Card>
        </Row>
        {grid}
        {f.left > 0 && finish && <Ends rows={making} expected={finish.expected} day={day} due={row?.due ?? null} paceDays={finish.paceDays} />}
      </>}
      {!mend && <Card title="What happened last" end={papers.length > 0 && <Button variant="quiet" onClick={() => go("papers")}>All papers</Button>}>
        {live.length === 0 ? <p className="thing-note">No paper is recorded on it yet.</p> : <div className="thing-log">{live.map((p) => <div key={p.id}><small>{p.day ? formatDayShort(p.day) : ""}</small><b>{p.stage}</b><span>{didSay(p)}</span><span className="thing-note">{[p.machine, p.shift].filter(Boolean).join(", ")}</span></div>)}</div>}
      </Card>}
    </>}
  </>);
}

/** How late it is, or when it is due, and the day it is expected. */
function When({ late, due, finish, left, reading, reason }: { late: number | null; due: string | null; finish: OrderFinish | null; left: number; reading: boolean; reason: string | null }) {
  const ends = Object.values(finish?.expected ?? {}), whole = finish?.whole ?? null, last = whole?.day ? endSays(whole) : null;
  const tone: Tone = late !== null ? "bad" : left <= 0 ? "ok" : ends.some((e) => (e.lateBy ?? 0) > 0) ? "mid" : "ok";
  return (
    <Card title={late !== null ? "Late" : left <= 0 ? "Finished" : due ? "Due" : "Expected"}>
      <strong className="thing-big" data-tone={tone}>{late !== null ? `${formatFigure(late)} ${late === 1 ? "day" : "days"}` : left <= 0 ? "Done" : due ? formatDayShort(due) : last ? last : reading ? "…" : "Not known"}</strong>
      {late !== null && due && <p>Due {formatDayShort(due)}</p>}
      {left > 0 && (due || !last) && <p>{last ? expectedSays(whole!) : reading ? "Expected day being worked out" : whole ? "Too few papers to expect a day by" : ""}</p>}
      {late !== null && <p className="thing-note">{reason ? `Reason: ${reason}` : "No reason written yet"}</p>}
    </Card>
  );
}

const between = (a: string, b: string) => Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000));
/** When each part is expected, on one line of time from the day on screen. */
function Ends({ rows, expected, day, due, paceDays }: { rows: readonly NeedRow[]; expected: Record<string, Expected>; day: string; due: string | null; paceDays: number | null }) {
  const open = rows.filter((r) => r.left > 0);
  if (!open.length) return null;
  return (
    <Card title="When each part is expected" note={due ? `due ${formatDayShort(due)}` : undefined}>
      <LyingRows wide least={14} rows={open.map((r) => { const e = expected[r.key], w = endWords(e, r.left); return { key: r.key, label: <Named name={r.name} />, n: e?.day ? between(day, e.day) : 0, open: !!e && !e.day, tone: w.tone, says: w.words }; })} />
      <p className="thing-note">A longer bar is a later day.{paceDays ? ` At the pace of the last ${formatFigure(paceDays)} recorded days.` : ""}</p>
    </Card>
  );
}
