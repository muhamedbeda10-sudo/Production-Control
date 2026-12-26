"use client";

import { useMemo, useState } from "react";
import { CircleAlert, TriangleAlert } from "lucide-react";
import { Beside, Button, DataTable, Empty, Explained, Figure, Figures, Link, Notice, PageHead, Section, SidePanel, Spark, Status, Steps, TreeTable, type Column, type SidePanelProps, type Step } from "hadi-ui";
import { Page } from "hadi-ui/templates";
import { setRound, TellStory } from "@/components/pages/helpers";
import { useAddress } from "@/components/pages/useAddress";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { hrefWithLine, LINE_NAME, PRODUCT_LINES, type ProductLine } from "@/lib/domain/lines";
import { traceHref } from "@/lib/domain/links";
import { HELD_LABEL } from "@/lib/domain/orderBoard";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import { daySteps } from "@/lib/tracking/daySteps";
import type { TodayLineRow, TodayPage as Feed } from "@/lib/server/todayPage";
import { todayStory } from "@/lib/tracking/pageStories";
import { FIRST_ROWS, joined, type Decision, type KindRow } from "@/lib/tracking/decideFirst";

const NONE = "–";
/** How many types stand under a line before the rest are folded into one row. */
const KINDS = 6;

/** Where a row of "Decide first" opens, in words and address. */
function opens(r: Decision, d: PageDay): { word: string; href?: string } {
  // these rows count the whole day, so what they open does too
  const orders = (more: string) => dayHref(`${hrefWithLine("/orders", r.line ?? "TR")}&${more}`, d), records = (view: string) => dayHref(`/records?view=${view}`, { ...d, shift: "full" });
  switch (r.kind) {
    case "late": return { word: "Late orders", href: orders("view=order&only=late") };
    case "soon": return { word: "Will be late", href: orders("view=order&only=soon") };
    case "plan": return { word: "The plan", href: orders(`view=plans${r.at ? `&month=${encodeURIComponent(r.at)}` : ""}`) };
    case "nothing": return { word: "Its rows", href: records("look") };
    case "waiting": return { word: "Its orders" };
    case "stood": return { word: "Their stops", href: records(`stops&span=7${r.at ? `&q=${encodeURIComponent(r.at)}` : ""}`) };
    case "outside": return { word: "Outside the plan", href: records("outside") };
  }
}

/** Today, built anew (ADR 0134, R016 to R020): what of the three lines to decide first, the day's four steps, and each
 *  line by its types. Every row opens the page its figure is from. */
export function TodayPage({ page, d }: { page: Feed; d: PageDay }) {
  const [more, setMore] = useState(false), [open, setOpen] = useAddress("open");
  const rows = more ? page.rows : page.rows.slice(0, FIRST_ROWS), hidden = page.rows.slice(FIRST_ROWS);
  const line = PRODUCT_LINES.find((l) => l === open), of = page.lines.find((l) => l.line === line);
  const panel = open === "shift" ? <ShiftPanel page={page} d={d} onClose={() => setOpen("")} /> : open === "waiting" ? <WaitingPanel page={page} d={d} onClose={() => setOpen("")} /> : of ? <LinePanel row={of} d={d} steps={page.lines.length > 1 ? { keys: page.lines.map((l) => l.line), now: of.line, onGo: setOpen } : undefined} onClose={() => setOpen("")} /> : undefined;
  const story = useMemo(() => todayStory(page.rows.map((row) => ({ row, href: opens(row, d).href ?? dayHref("/today?open=waiting", d) })), page.lines), [page, d]);
  return (
    <Beside name="today" panel={panel}>
      <Page>
        <TellStory page="today" story={story} />
        <PageHead title={d.day === d.today ? "Today: decide first" : `${formatDayShort(d.day)}: decide first`}
          sub={`${d.day === d.today ? "The three lines together, the most harmful first" : d.day === d.newest ? `The last day with papers, the most harmful first. Nothing is recorded for ${formatDayShort(d.today)} yet.` : "An older day, as it was recorded, the most harmful first"}${d.shift === "full" ? "" : ". Both shifts; the steps under it are the shift picked"}`} />
        <div className="new-today">
          <DataTable label="Decide first" zoom={false} columns={decideColumns(d, () => setOpen(open === "waiting" ? "" : "waiting"))} rows={rows} rowKey={(r) => `${r.kind}|${r.line ?? ""}`} rowTone={(r) => r.tone} phone="cards"
            empty={<Empty title="Nothing asks for a decision">No order is late or will be, every plan finishes, and no piece waits.</Empty>} />
          {page.stopsUnread && <Notice tone="warning">The machine stops could not be read just now, so no machine that stood is named here. Refresh the page to try again.</Notice>}
          {hidden.length > 0 && <Button variant="quiet" aria-expanded={more} onClick={() => setMore(!more)}>{more ? "Show the first seven only" : `Show ${formatFigure(hidden.length)} more: ${joined(hidden.map((r) => `${r.what.toLowerCase()}${r.line ? ` (${LINE_NAME[r.line]})` : ""}`))}`}</Button>}
          <Section title="The day's four steps" note={d.shift === "full" ? "Both shifts" : d.shift === "day" ? "Day shift" : "Night shift"} end={<>{page.shift && <Button aria-pressed={open === "shift"} onClick={() => setOpen(open === "shift" ? "" : "shift")}>The shift in figures</Button>}<Button onClick={() => setRound(0)}>Go through them</Button></>}>
            <Steps label="The day's four steps" steps={daySteps(page.steps, page.painted).map(({ how, ...s }): Step => ({ ...s, figure: how ? <Explained label={s.label} {...how}>{s.figure}</Explained> : s.figure, action: <Link href={dayHref(s.href, d)}>{s.link}</Link> }))} />
          </Section>
          <Section title="The lines and their types" note={`Open orders of the plans in work, counted to ${formatDayShort(page.mtrTo && page.mtrTo > d.day ? page.mtrTo : d.day)}`}>
            <TreeTable label="The lines and their types" name="today-lines" columns={lineColumns(d, setOpen)} rows={page.lines.map(lineNode)} rowKey={(n) => n.key} under={(n) => n.under} />
            <p className="hd-muted new-foot">A line&apos;s own row counts its whole plan, a type&apos;s row its open orders only. A unit stands at the step it needs next. Late as of {formatDayShort(d.day)}.</p>
          </Section>
        </div>
      </Page>
    </Beside>
  );
}

function decideColumns(d: PageDay, onWaiting: () => void): Column<Decision>[] {
  const two = (a: string, b: string, strong = false) => <span className="new-two">{strong ? <b>{a}</b> : <span>{a}</span>}{b && <span className="hd-muted">{b}</span>}</span>;
  const plain = { sortable: false, filterable: false } as const;
  return [
    { id: "what", header: "What is wrong", value: (r) => r.what, width: 225, ...plain, cell: (r) => <span className="new-wrong" data-tone={r.tone}>{r.tone === "danger" ? <CircleAlert size={18} aria-hidden /> : <TriangleAlert size={18} aria-hidden />}<b>{r.what}</b></span> },
    { id: "where", header: "Where", value: (r) => r.where, width: 185, ...plain, cell: (r) => two(r.where, r.line ? r.muchMore : "") },
    { id: "much", header: "How much", value: (r) => r.much, width: 150, ...plain, cell: (r) => two(r.much, r.line ? "" : r.muchMore, true) },
    { id: "since", header: "Since", value: (r) => r.since, width: 145, ...plain, cell: (r) => two(r.since, r.sinceMore) },
    { id: "holds", header: "What holds it", value: (r) => r.holds, width: 290, ...plain, cell: (r) => <span className="new-two">{r.holds}</span> },
    { id: "open", header: "Open", value: (r) => opens(r, d).word, width: 125, ...plain, cell: (r) => { const o = opens(r, d); return o.href ? <Link href={o.href}>{o.word}</Link> : <button type="button" className="new-link" onClick={onWaiting}>{o.word}</button>; } },
  ];
}

/** A line, a type of it, or the types that were folded into one row. */
interface Node { key: string; line: ProductLine; name: string; kind: string | null; whole?: TodayLineRow; orders: number; planned: number; made: number; left: number; late: number; most: KindRow["most"]; under?: Node[] }
const kindName = (line: ProductLine, kind: string) => (line === "TR" && /^\d/.test(kind) ? `${kind} kVA` : kind);
const kindNode = (line: ProductLine) => (k: KindRow): Node => ({ ...k, key: `${line}|${k.kind}`, line, name: kindName(line, k.kind) });
function lineNode(l: TodayLineRow): Node {
  const all = l.kinds.map(kindNode(l.line)), rest = all.length > KINDS + 1 ? all.slice(KINDS) : [];
  const sum = (rows: Node[], k: "orders" | "planned" | "made" | "left" | "late") => rows.reduce((n, r) => n + r[k], 0);
  return {
    key: l.line, line: l.line, name: LINE_NAME[l.line], kind: null, whole: l, orders: sum(all, "orders"), planned: l.planned, made: l.made, left: l.left, late: l.late, most: null,
    under: rest.length ? [...all.slice(0, KINDS), { key: `${l.line}|rest`, line: l.line, name: `${formatFigure(rest.length)} more types`, kind: null, orders: sum(rest, "orders"), planned: sum(rest, "planned"), made: sum(rest, "made"), left: sum(rest, "left"), late: sum(rest, "late"), most: null, under: rest }] : all,
  };
}
const finishedWords = (l: TodayLineRow) => (l.finished.made === null ? "No paper of the day" : `${formatFigure(l.finished.made)} that day${l.finished.target === null ? "" : `, target ${formatFigure(l.finished.target)}`}`);

function lineColumns(d: PageDay, open: (line: string) => void): Pick<Column<Node>, "id" | "header" | "value" | "cell" | "kind" | "width">[] {
  const n = (id: "orders" | "planned" | "made" | "left", header: string) => ({ id, header, value: (r: Node) => r[id], kind: "number" as const, width: 105, cell: (r: Node) => (r.whole ? <b>{formatFigure(r[id])}</b> : formatFigure(r[id])) });
  return [
    { id: "name", header: "Type", value: (r) => r.name, width: 260, cell: (r) => (r.whole ? <b>{r.name}</b> : r.kind === null ? r.name : <Link href={dayHref(`${hrefWithLine("/orders", r.line)}&view=order&kind=${encodeURIComponent(r.kind)}`, d)}>{r.name}</Link>) },
    n("orders", "Open orders"), n("planned", "Planned"),
    { ...n("made", "Made"), width: 165, cell: (r) => (r.whole ? <span className="new-two"><b>{formatFigure(r.made)}</b><button type="button" className="new-link" onClick={() => open(r.line)}>{finishedWords(r.whole)}</button></span> : formatFigure(r.made)) },
    n("left", "Left"),
    { id: "late", header: "Late", value: (r) => r.late, kind: "number", width: 85, cell: (r) => (r.late ? <Status tone="danger">{formatFigure(r.late)}</Status> : NONE) },
    { id: "most", header: "Where most of it stands", value: (r) => (r.most ? HELD_LABEL[r.most.held] : ""), width: 240, cell: (r) => (r.most ? `${formatFigure(r.most.units)}: ${HELD_LABEL[r.most.held].toLowerCase()}` : r.whole ? <button type="button" className="new-link" onClick={() => open(r.line)}>See its stations</button> : NONE) },
  ];
}

/** A line's last seven days against its target, and its units by the station each needs next. */
function LinePanel({ row, d, steps, onClose }: { row: TodayLineRow; d: PageDay; steps: SidePanelProps["steps"]; onClose: () => void }) {
  // a transformer painted and not delivered is made too
  const past = row.finished.piles.reduce((n, p) => n + (p.key === "done" || p.key === "deliver" ? p.qty ?? 0 : 0), 0), early = row.made - past, some = (n: number) => `${formatFigure(n)} unit${n === 1 ? "" : "s"}`;
  const l = row.finished, days = [...l.trend].reverse(), orders = dayHref(hrefWithLine("/orders", row.line), d);
  return (
    <SidePanel panelKey={row.line} steps={steps} title={LINE_NAME[row.line]} sub={`Finished: ${finishedWords(row).toLowerCase()}`} onClose={onClose} actions={<Link href={orders}>Its orders by station</Link>}>
      <Section level={3} title="The last seven days" note={<Spark label="Units finished, the last seven days" values={l.trend.map((p) => p.made)} limit={l.target ?? undefined} />}>
        <DataTable label={`${LINE_NAME[row.line]}, the last seven days`} zoom={false} rows={days} rowKey={(p) => p.day} columns={[
          { id: "day", header: "Day", value: (p) => p.day, kind: "date", width: 105, sortable: false, filterable: false, cell: (p) => formatDayShort(p.day) },
          { id: "made", header: "Finished", value: (p) => p.made, kind: "number", width: 95, sortable: false, filterable: false, cell: (p) => (p.made === null ? <span className="hd-muted">{p.state === "off" ? "Day off" : "No paper"}</span> : <b>{formatFigure(p.made)}</b>) },
          { id: "target", header: "Target", value: (p) => p.target, kind: "number", width: 80, sortable: false, filterable: false, cell: (p) => (p.target === null ? NONE : formatFigure(p.target)) },
          { id: "diff", header: "Gap", value: (p) => p.diff, kind: "number", width: 85, sortable: false, filterable: false, cell: (p) => (p.diff === null ? NONE : <Status tone={p.diff < 0 ? "danger" : "success"}>{p.diff > 0 ? "+" : p.diff < 0 ? "−" : ""}{formatFigure(Math.abs(p.diff))}</Status>) },
        ]} />
        <p className="hd-muted">{l.madeHow.counts} {l.madeHow.rule}</p>
      </Section>
      <Section level={3} title="Where its units stand" note={`${formatFigure(l.planned)} planned`}>
        <Figures label="Where its units stand">{l.piles.map((p) => <Figure key={p.key} value={p.qty === null ? NONE : formatFigure(p.qty)} label={p.label} note={p.note ?? undefined} />)}</Figures>
        <p className="hd-muted">{l.pilesHow.counts}{early > 0 && ` The line's own row counts ${formatFigure(row.made)} made: ${some(early)} of them an order counts already, before the papers of the last steps came in, so they stand here at the step those papers are for.`}</p>
      </Section>
    </SidePanel>
  );
}

/** The orders whose pieces wait for a missing part: what "Decide first" adds up. */
function WaitingPanel({ page, d, onClose }: { page: Feed; d: PageDay; onClose: () => void }) {
  const rows = page.waiting;
  return (
    <SidePanel panelKey="waiting" title="Pieces wait for a missing part" sub={`${formatFigure(rows.reduce((n, r) => n + r.pieces, 0))} pieces on ${formatFigure(new Set(rows.map((r) => r.mo)).size)} orders`} onClose={onClose} actions={<Link href={dayHref("/reports/missing-parts", d)}>The parts each one lacks</Link>}>
      <DataTable label="Pieces wait for a missing part" zoom={false} noun={{ one: "component", other: "components" }} pageSize={50} rows={rows} rowKey={(r) => `${r.line}|${r.mo}|${r.part}|${r.stage}`} columns={[
        { id: "mo", header: "Order", value: (r) => r.mo, width: 165, cell: (r) => <span className="new-two"><Link href={dayHref(traceHref({ mo: r.mo, line: r.line }), d)}>{r.mo}</Link><span className="hd-muted">{r.part}</span></span> },
        { id: "pieces", header: "Pieces", value: (r) => r.pieces, kind: "number", width: 90, total: "sum", cell: (r) => <b>{formatFigure(r.pieces)}</b> },
        { id: "done", header: "Whole units", value: (r) => r.done, kind: "number", width: 125, cell: (r) => <span className="new-two"><span>{formatFigure(r.done)} of {formatFigure(r.plan)}</span><span className="hd-muted">{r.stage}</span></span> },
      ]} />
      <p className="hd-muted">A piece counts once, at the stage where most of them stand: made, and in no whole unit yet because another part of the unit is short.</p>
    </SidePanel>
  );
}

/** The shift's attendance, stops, machines and deliveries. */
function ShiftPanel({ page, d, onClose }: { page: Feed; d: PageDay; onClose: () => void }) {
  const v = page.shift;
  const to = (view: string) => dayHref(`/records?view=${view}`, d);
  return (
    <SidePanel panelKey="shift" title="The shift in figures" sub={`${formatDayShort(d.day)}, ${d.shift === "full" ? "both shifts" : `${d.shift} shift`}`} onClose={onClose}>
      {!v ? <Empty title="No paper is recorded on this day yet" /> : (
        <Figures label="The shift in figures">
          <Figure value={formatFigure(v.present)} label="present" href={to("attendance")} how={v.how.present} />
          <Figure value={formatFigure(v.absent)} label="absent" href={to("attendance")} how={v.how.absent} />
          <Figure value={formatFigure(v.manHours)} label="man-hours" how={v.how.manHours} />
          <Figure value={v.stopHours === null ? NONE : formatFigure(v.stopHours)} unit={v.stopHours === null ? undefined : "h"} label={d.shift === "full" ? "machine stops" : "machine stops, whole day"} href={to("stops")} how={v.how.stops} />
          <Figure value={formatFigure(v.machines)} label="machines working" href={to("machines")} how={v.how.machines} />
          <Figure value={formatFigure(v.supplied)} label="pieces to Area 2" href={dayHref(`/handover?step=mtr&from=${d.day}&to=${d.day}`, d)} how={v.how.supplied} />
        </Figures>
      )}
    </SidePanel>
  );
}
