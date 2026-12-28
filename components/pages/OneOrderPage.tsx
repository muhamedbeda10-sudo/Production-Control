"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Badge, Beside, Button, Facts, Figure, Figures, IconButton, Link, Loading, Notice, PageHead, Section, SidePanel, Status } from "hadi-ui";
import { OrdersTabs } from "@/components/pages/orders/OrdersTabs";
import { Strip } from "@/components/pages/strip/Strip";
import { Copy, Network } from "lucide-react";
import { NeedsList } from "@/components/pages/NeedsList";
import { useCopy } from "@/components/pages/useCopy";
import { useLeave } from "@/components/pages/useLinksAsk";
import { useAddress } from "@/components/pages/useAddress";
import { componentName } from "@/lib/domain/componentName";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { LINE_WORD, hrefWithLine, type ProductLine } from "@/lib/domain/lines";
import { handoverHref, planHref, traceHref } from "@/lib/domain/links";
import { lateHow } from "@/lib/domain/orderBoard";
import { orderHow } from "@/lib/domain/orderFigures";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import type { OrderFinish, OrderPage } from "@/lib/server/orderPage";
import type { MapRowView } from "@/lib/server/partsMap";
import { CLOSING_FROM } from "@/lib/tracking/closingFeed";
import { noteSaysDone } from "@/lib/tracking/delays";
import { endSays } from "@/lib/domain/orderEnd";
import { orderSentence } from "@/lib/tracking/orderSays";

const BomTreeView = dynamic(() => import("@/components/pages/tree/BomTreeView").then((m) => m.BomTreeView), { ssr: false, loading: () => <Loading rows={8} /> });
// what stands behind a press comes with its first use, so the page opens light (docs/performance.md)
const PartsEnough = dynamic(() => import("@/components/pages/PartsEnough").then((m) => m.PartsEnough));
const CutPrograms = dynamic(() => import("@/components/pages/CutPrograms").then((m) => m.CutPrograms));
const OrderPapers = dynamic(() => import("@/components/pages/OrderRecords").then((m) => m.OrderPapers));
const OrdersOfIt = dynamic(() => import("@/components/pages/OrderRecords").then((m) => m.OrdersOfIt));
const PlanRows = dynamic(() => import("@/components/pages/OrderRecords").then((m) => m.PlanRows));
const ClosingRows = dynamic(() => import("@/components/pages/OrderRecords").then((m) => m.ClosingRows));
const OrderHistory = dynamic(() => import("@/components/pages/OrderRecords").then((m) => m.OrderHistory), { ssr: false });
const LateNote = dynamic(() => import("@/components/pages/LateNote").then((m) => m.LateNote), { ssr: false });
const MapLineHistory = dynamic(() => import("@/components/pages/setup/MapLineHistory").then((m) => m.MapLineHistory), { ssr: false });
const PartsMap = dynamic(() => import("@/components/pages/setup/PartsMap").then((m) => m.PartsMap), { ssr: false });

const days = (n: number) => `${formatFigure(n)} ${n === 1 ? "day" : "days"} late`;
const many = (n: number, one: string) => `${formatFigure(n)} ${one}${n === 1 ? "" : "s"}`;

/** One order (or a BoM's orders) on the new pages (ADR 0134): the orders waiting where it waits beside it, one sentence
 *  on top, its figures, its tree, its handover and why it is late. Its records open in place of its tree,
 *  from the buttons, and are in the address (`?show=`). */
export function OneOrderPage({ page, later, line, d, canNote, canMap }: { page: OrderPage; /** The expected finish, when it was still being read as the page opened. */ later: Promise<OrderFinish> | null; line: ProductLine; d: PageDay; canNote: boolean; canMap: boolean }) {
  const { one, figures: f, notes } = page, router = useRouter();
  const [came, setCame] = useState<{ day: string; finish: OrderFinish } | null>(null);
  useEffect(() => { let on = true; void (later ?? Promise.resolve(page.finish)).then((x) => { if (on && x) setCame({ day: d.day, finish: x }); }); return () => { on = false; }; }, [later, page.finish, d.day]);
  // after a write the finish read before stays until the new one is in; another day's never does
  const finish = page.finish ?? (came?.day === d.day ? came.finish : null), expected = finish?.expected ?? {};
  const [show, setShowNow] = useAddress("show"), [as, setAs] = useAddress("as"), [side, setSideNow] = useAddress("side");
  // a reason typed beside the order is asked about before another panel takes its place
  const [mapLine, setMapLine] = useState<MapRowView | null>(null), setShow = (next: string) => { setMapLine(null); setShowNow(next); }, [leave, asks] = useLeave(), setSide = (next: string) => leave(() => { setMapLine(null); setSideNow(next); }), copy = useCopy();
  const row = page.scope === "mo" && one?.rows.length === 1 ? one.rows[0] : null, late = page.scope === "mo" ? page.late[page.name.toUpperCase()] : undefined;
  const hrefOf = (to: { mo?: string; bom?: string }) => dayHref(traceHref({ ...to, line }), d);
  const orders = dayHref(hrefWithLine("/orders", line), d);
  const whole = finish?.whole ?? null, says = one ? orderSentence(f, one.needs, whole, late?.daysLate ?? null) : null;
  const closed = !!one && one.rows.every((r) => r.held === "closed"), how = orderHow(line, f);

  const records = [
    { key: "papers", label: many(page.papers.length, "paper"), body: <OrderPapers rows={page.papers} name={page.name} ofMany={page.scope === "bom"} line={line} hrefOf={hrefOf} /> },
    ...(page.scope === "bom" && one ? [{ key: "orders", label: many(one.rows.length, "order"), body: <OrdersOfIt one={one} late={page.late} line={line} hrefOf={hrefOf} /> }] : []),
    ...(page.planRows.length ? [{ key: "plan", label: "Plan rows", body: <PlanRows rows={page.planRows} name={page.name} /> }] : []),
    ...(page.closing.length ? [{ key: "closing", label: "Closing rows", body: <ClosingRows rows={page.closing} name={page.name} /> }] : []),
    ...(canMap && page.bom ? [{ key: "map", label: "Parts map", body: <PartsMap line={line} model={page.bom} mo={page.scope === "mo" ? page.name : ""} onChanged={() => router.refresh()} onHistory={(r) => leave(() => { setSideNow(""); setMapLine(r); })} /> }] : []),
  ];
  // an order known from its papers alone has no plan to show: it opens on them
  const open = as === "tree" ? undefined : records.find((r) => r.key === (show || (one ? "" : "papers")));
  // the order opens on its tree; its figures as rows are one press away
  const table = !open && !!one && as === "table", tree = !open && !table;
  const facts = [row?.kva && line === "TR" ? `${row.kva} kVA` : row?.kva, row?.soi, ...(row?.facts ?? []).map((x) => (x.label === "Rating" ? x.value : `${x.label} ${x.value}`))].filter(Boolean).join(", ");

  // an order is named by its BoM, its own number under it (Beda 27-12)
  const named = page.scope === "mo" ? page.bom || page.name : page.name;
  const main = (
    <div className="new-order-main">
      <PageHead named title={<>{named} <IconButton label={`Copy ${named}`} icon={<Copy size={16} aria-hidden />} onClick={() => copy(named)} />{closed && <> <Badge>Closed</Badge></>}{row && (row.urgent || row.priority) && <> <Badge>Urgent</Badge></>}{page.noPartsMap && <> <Status tone="warning">No parts map</Status></>}</>}
        sub={<>{page.scope === "mo" ? page.bom && <>{page.name} <IconButton label={`Copy ${page.name}`} icon={<Copy size={16} aria-hidden />} onClick={() => copy(page.name)} /> <Link href={hrefOf({ bom: page.bom })}>Every order of it</Link>{row?.months.map((m) => <span key={m}>, <Link href={dayHref(planHref(line, m), d)}>the plan of {m}</Link></span>)}</> : one && many(one.rows.length, "order")}{facts && `, ${facts}`}
          {page.siblings.length > 0 && <>. Its family: {page.siblings.map((s, i) => <span key={s}>{i > 0 && ", "}<Link href={hrefOf({ bom: s })}>{s}</Link></span>)}</>}</>}
        actions={<>
          <Button aria-pressed={tree} icon={<Network size={16} aria-hidden />} onClick={() => { setShow(""); setAs(one ? "" : "tree"); }}>Tree</Button>
          {one && one.needs.length > 0 && <Button aria-pressed={table} onClick={() => { setShow(""); setAs("table"); }}>As a table</Button>}
          {records.map((r) => <Button key={r.key} aria-pressed={r === open} onClick={() => { setAs(""); setShow(r === open ? "" : r.key); }}>{r.label}</Button>)}
          {page.scope === "mo" && <Button aria-pressed={side === "history"} onClick={() => setSide(side === "history" ? "" : "history")}>History</Button>}
          {late && canNote && <Button variant="main" onClick={() => setSide("reason")}>Write the reason</Button>}
        </>} />
      {says && <Notice tone={late ? "danger" : Object.values(expected).some((e) => (e.lateBy ?? 0) > 0) ? "warning" : f.left > 0 ? "info" : "success"}><b>{says.lead}.</b>{says.rest && ` ${says.rest}.`}</Notice>}
      <div className="new-figs"><Figures label={`Figures of ${page.name}`}>
        <Figure value={formatFigure(f.ordered)} label="ordered" how={how.ordered} />
        <Figure value={formatFigure(f.finished)} label="finished" how={how.finished} />
        <Figure value={f.delivered === null ? "–" : formatFigure(f.delivered)} label={f.delivered === null ? "delivery not recorded" : "delivered"} how={how.delivered} />
        <Figure value={formatFigure(f.left)} label="left" how={how.left} />
        {row && (late && row.due
          ? <Figure value={formatFigure(late.daysLate)} unit={late.daysLate === 1 ? "day" : "days"} label="late" tone="danger" note={`due ${formatDayShort(row.due)}`} how={lateHow(row.due, d.day)} />
          : <Figure value={row.due ? formatDayShort(row.due) : "–"} label={row.due ? "due" : "no due day"} />)}
        {!finish && f.left > 0 && !closed && <Figure value="…" label="expected finish" note="being worked out" />}
        {whole && f.left > 0 && <Figure value={whole.day ? endSays(whole) : "–"} label={whole.day ? "expected finish" : "expected finish not known yet"} note={whole.unknown.length ? `${componentName(whole.unknown[0].component)}: too few papers` : "at the floor's pace"}
          how={{ counts: "The day its last component is expected.", rule: `Its units walked through their stations day by day, at each one's pace of the last ${finish?.paceDays ?? 0} recorded days: the orders being worked on first, a unit one station a day.`, source: "Shift papers and the plan's order" }} />}
      </Figures></div>
      {open ? <Section title={open.label} end={one && <Button variant="quiet" onClick={() => setShow("")}>Back to its tree</Button>}>{open.body}</Section> : <>
        {tree && <BomTreeView line={line} {...(page.scope === "mo" ? { mo: page.name } : { bom: page.name })} day={d.day} canMap={canMap} onChanged={() => router.refresh()} />}
        {table && <>
          {f.left > 0 && !closed && <PartsEnough needs={one.needs} line={line} />}
          <Section title={one.finish.title} note={one.finish.sub}>
            <NeedsList rows={one.needs} expected={finish ? expected : null} ordered={f.ordered} note={<>
              Units out of {formatFigure(f.ordered)}{one.needs.some((r) => r.need > f.ordered) && "; a part made more than once a unit counts its pieces"}.{one.outside.map((x) => ` ${componentName(x.name)} comes from outside: ${formatFigure(x.done)} supplied.`)}
              {` Papers to ${formatDayShort(one.countedTo && one.countedTo < d.day ? one.countedTo : d.day)}`}{line === "TR" && one.countedTo && one.countedTo > d.day ? `, MTR to ${formatDayShort(one.countedTo)}` : ""}.
            </>} />
          </Section>
        </>}
        {one && one.programs.length > 0 && !closed && <CutPrograms of={one.programs} />}
        {one && <div className="new-pair">
          <Handover one={one} line={line} d={d} />
          {page.scope === "mo" && (late || notes.length > 0) && <Section title={late ? "Why it is late" : "Why it was late"} note={notes.length ? many(notes.length, "note") : undefined}>
            {!notes.length && <p className="hd-muted">No reason yet. Every reason written on this order stays here, also after it is finished.</p>}
            {notes.map((n) => (
              <Facts key={n.id} items={[
                { label: n.noted ? formatDayShort(n.noted) : "–", value: <>{n.reason ? <b>{n.reason}</b> : !n.action && <span className="hd-muted">No reason written</span>}{n.action && <div>{n.action}</div>}{n.expected && <div className="hd-muted">Expected {formatDayShort(n.expected)}</div>}{n.by && <div className="hd-muted">By {n.by}</div>}</> },
              ]} />
            ))}
            {notes[0] && f.left > 0 && noteSaysDone(notes[0]) && <Notice tone="warning">The last note says done, but {many(f.left, "unit")} still to finish. Correct the note or record the missing papers.</Notice>}
          </Section>}
        </div>}
      </>}
    </div>
  );
  const panel = mapLine && show === "map" ? <MapLineHistory row={mapLine} model={page.bom} onClose={() => setMapLine(null)} /> : side === "reason" && late && canNote ? (
    <SidePanel panelKey="reason" title={`Why is ${page.name} late?`} sub={`Kept on ${formatDayShort(d.day)}, with your name`} onClose={() => setSide("")}>
      <LateNote day={d.day} of={{ mo: page.name, moKey: late.moKey, reason: notes[0]?.reason ?? "", action: notes[0]?.action ?? "", expected: notes[0]?.expected ?? null, expectedTyped: !!notes[0]?.expected }} done={() => { setSideNow(""); router.refresh(); }} />
    </SidePanel>
  ) : side === "reason" && page.scope === "mo" ? (
    <SidePanel panelKey="reason" title={`Why is ${page.name} late?`} onClose={() => setSide("")}>
      <Notice tone="info">{late ? "It is late, and your account does not write the reason." : `It is not late on ${formatDayShort(d.day)}, so it needs no reason.`}{notes.length > 0 && " The reasons written on it stand on its page."}</Notice>
    </SidePanel>
  ) : side === "history" && page.scope === "mo" ? (
    <SidePanel panelKey="history" title="History" sub={`Who changed ${page.name} and its records`} onClose={() => setSide("")}><OrderHistory mo={page.name} /></SidePanel>
  ) : undefined;

  const group = one?.group;
  return (
    <Beside name="order" panel={panel}>
      {asks}
      <Strip label="Orders" views={<OrdersTabs d={d} />} />
      <div className="new-order" data-alone={group ? undefined : ""}>
        {group && (
          <nav className="new-rail hd-no-print" aria-label={`Orders held at ${group.label.toLowerCase()}`}>
            <header><b>{group.label}, {many(group.rows.length, "order")}</b><Link href={orders}>Back</Link></header>
            {group.rows.map((r) => { const l = page.late[r.mo.toUpperCase()]; return (
              <Link key={`${r.mo}|${r.months[0] ?? ""}`} href={hrefOf({ mo: r.mo })} aria-current={r.mo === page.name ? "page" : undefined}>
                <b>{r.bom || r.mo}</b>{l ? <Status tone="danger">{days(l.daysLate)}</Status> : <span />}
                <span className="hd-muted">{[r.mo, r.heldPart].filter(Boolean).join(", ")}</span><span className="hd-muted">{formatFigure(r.left)} left</span>
              </Link>); })}
          </nav>
        )}
        {main}
      </div>
    </Beside>
  );
}

/** What went to Area 2 and what still waits here. */
function Handover({ one, line, d }: { one: NonNullable<OrderPage["one"]>; line: ProductLine; d: PageDay }) {
  const h = one.handover;
  return (
    <Section title="Handover">
      <Facts items={[
        { label: "Painted", value: h.painted || "Nothing yet" },
        { label: "On the MTR", value: h.sets === null ? `Not recorded for the ${LINE_WORD[line]}` : many(h.sets, "full set") },
        ...(h.sets !== null ? [{ label: "Still in our area", value: h.inArea || "Nothing" }] : []),
        { label: "Closing log", value: h.waiting > 0 ? <Link href={dayHref(handoverHref("tolog"), d)}>{formatFigure(h.waiting)} to log</Link> : h.closed.rows ? `${formatFigure(h.closed.done)} of ${formatFigure(h.closed.rows)} closed` : `Nothing waiting. What was finished before ${formatDayShort(CLOSING_FROM)} closed on the old log` },
      ]} />
    </Section>
  );
}
