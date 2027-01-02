"use client";

import { Against, DataTable, Empty, Figure, Figures, Link, LyingBars, Section, SidePanel, Spark, Status, type SidePanelProps } from "hadi-ui";
import { OrderName, orderWords } from "@/components/pages/OrderName";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { LINE_NAME, type ProductLine } from "@/lib/domain/lines";
import { handoverHref, ordersHref, traceHref } from "@/lib/domain/links";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import type { TodayLine } from "@/lib/server/today";
import type { TodayPage as Feed } from "@/lib/server/todayPage";
import { deptTitle } from "@/lib/tracking/deptParts";
import type { DeptShare } from "@/lib/tracking/dayDepts";

const NONE = "–";
const finishedWords = (l: TodayLine) => (l.made === null ? "No paper of the day" : `${formatFigure(l.made)} that day${l.target === null ? "" : `, target ${formatFigure(l.target)}`}`);

/** A line's last seven days against its target, and its units by the station each needs next. */
function LinePanel({ line: l, d, steps, onClose }: { line: TodayLine; d: PageDay; steps: SidePanelProps["steps"]; onClose: () => void }) {
  const days = [...l.trend].reverse(), orders = dayHref(ordersHref("station", l.line), d);
  return (
    <SidePanel panelKey={l.line} steps={steps} title={LINE_NAME[l.line]} sub={`Finished: ${finishedWords(l).toLowerCase()}`} onClose={onClose} actions={<Link href={orders}>Its orders by station</Link>}>
      <Section level={3} title="The last seven days" note={<Spark label="Units finished, the last seven days" values={l.trend.map((p) => p.made)} limit={l.target ?? undefined} />}>
        <DataTable label={`${LINE_NAME[l.line]}, the last seven days`} zoom={false} rows={days} rowKey={(p) => p.day} columns={[
          { id: "day", header: "Day", value: (p) => p.day, kind: "date", width: 105, sortable: false, filterable: false, cell: (p) => formatDayShort(p.day) },
          { id: "made", header: "Finished", value: (p) => p.made, kind: "number", width: 95, sortable: false, filterable: false, cell: (p) => (p.made === null ? <span className="hd-muted">{p.state === "off" ? "Day off" : "No paper"}</span> : <b>{formatFigure(p.made)}</b>) },
          { id: "target", header: "Target", value: (p) => p.target, kind: "number", width: 80, sortable: false, filterable: false, cell: (p) => (p.target === null ? NONE : formatFigure(p.target)) },
          { id: "diff", header: "Gap", value: (p) => p.diff, kind: "number", width: 85, sortable: false, filterable: false, cell: (p) => (p.diff === null ? NONE : <Status tone={p.diff < 0 ? "danger" : "success"}>{p.diff > 0 ? "+" : p.diff < 0 ? "−" : ""}{formatFigure(Math.abs(p.diff))}</Status>) },
        ]} />
        <p className="hd-muted">{l.madeHow.counts} {l.madeHow.rule}</p>
      </Section>
      <Section level={3} title="Where its units stand" note={`${formatFigure(l.planned)} planned`}>
        <Figures label="Where its units stand">{l.piles.map((p) => <Figure key={p.key} value={p.qty === null ? NONE : formatFigure(p.qty)} label={p.label} note={p.note ?? undefined} />)}</Figures>
        <p className="hd-muted">{l.pilesHow.counts}</p>
      </Section>
    </SidePanel>
  );
}

/** A department's day by component, whole units against the target of each (#1333): behind its share in the table. */
function DeptPanel({ of: x, d, rowsHref, onClose }: { of: { key: string; label: string; line: ProductLine; share: DeptShare }; d: PageDay; rowsHref: string | null; onClose: () => void }) {
  const { parts, share, word } = x.share, units = parts.filter((p) => p.units !== null), pieces = parts.filter((p) => p.units === null);
  return (
    <SidePanel panelKey={x.key} title={`${x.label}${word && `: ${word}`}`} sub={`${LINE_NAME[x.line]}, ${formatDayShort(d.day)}, ${d.shift === "full" ? "both shifts" : `${d.shift} shift`}${share === null ? "" : `: ${share}% of the target`}`} onClose={onClose} actions={rowsHref && <Link href={rowsHref}>Its rows of the day</Link>}>
      {units.length > 0 && <Against title={deptTitle(units)} words={{ actual: "Whole units", plan: "Target" }}
        items={units.map((p) => ({ label: p.name, actual: p.units, plan: p.target, unit: "units", note: p.units === 0 && p.pieces > 0 ? `${formatFigure(p.pieces)} pieces, no whole unit` : undefined }))} />}
      {/* the target counts whole units: pieces are drawn beside each other, never against it (ADR 0129) */}
      {pieces.length > 0 && <Section title={units.length ? "Counted in pieces" : "The pieces of each component"} note={share === null ? undefined : "The target counts whole units"}>
        <LyingBars label="Pieces of each component" unit="pieces" items={[...pieces].sort((a, b) => b.pieces - a.pieces).map((p) => ({ label: p.name, value: p.pieces }))} />
      </Section>}
    </SidePanel>
  );
}

/** The orders whose pieces wait for a missing part: behind "waiting for a part". */
function WaitingPanel({ page, d, onClose }: { page: Feed; d: PageDay; onClose: () => void }) {
  const rows = page.waiting;
  return (
    <SidePanel panelKey="waiting" title="Pieces wait for a missing part" sub={`${formatFigure(rows.reduce((n, r) => n + r.pieces, 0))} pieces on ${formatFigure(new Set(rows.map((r) => r.mo)).size)} orders`} onClose={onClose} actions={<Link href={dayHref("/reports/missing-parts", d)}>The parts each one lacks</Link>}>
      <DataTable label="Pieces wait for a missing part" zoom={false} noun={{ one: "component", other: "components" }} pageSize={50} rows={rows} rowKey={(r) => `${r.line}|${r.mo}|${r.part}|${r.stage}`} columns={[
        { id: "mo", header: "BoM", value: (r) => orderWords(r.bom ?? "", r.mo), width: 165, cell: (r) => <OrderName bom={r.bom ?? ""} mo={r.mo} href={dayHref(traceHref({ mo: r.mo, line: r.line }), d)}><span>{r.part}</span></OrderName> },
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
  const to = (view: string) => dayHref(`${view === "machines" ? "/today?view=machines" : `/records?view=${view}`}`, d);
  return (
    <SidePanel panelKey="shift" title="The shift in figures" sub={`${formatDayShort(d.day)}, ${d.shift === "full" ? "both shifts" : `${d.shift} shift`}`} onClose={onClose}>
      {!v ? <Empty title="No paper is recorded on this day yet" /> : (
        <Figures label="The shift in figures">
          <Figure value={formatFigure(v.present)} label="present" href={to("attendance")} how={v.how.present} />
          <Figure value={formatFigure(v.absent)} label="absent" href={to("attendance")} how={v.how.absent} />
          <Figure value={formatFigure(v.manHours)} label="man-hours" how={v.how.manHours} />
          <Figure value={v.stopHours === null ? NONE : formatFigure(v.stopHours)} unit={v.stopHours === null ? undefined : "h"} label={d.shift === "full" ? "machine stops" : "machine stops, whole day"} href={to("stops")} how={v.how.stops} />
          <Figure value={formatFigure(v.machines)} label="machines working" href={to("machines")} how={v.how.machines} />
          <Figure value={formatFigure(v.supplied)} label="pieces to Area 2" href={dayHref(`${handoverHref("mtr")}&from=${d.day}&to=${d.day}`, d)} how={v.how.supplied} />
        </Figures>
      )}
    </SidePanel>
  );
}

/** What a press on Today opens beside it, but for a machine: the shift, what waits, a department's figure, a line. */
export function DayPanel({ page, d, open, dept, line, rowsHref, onGo, onClose }: { page: Feed; d: PageDay; open: string; dept?: Parameters<typeof DeptPanel>[0]["of"]; line?: TodayLine; rowsHref: string | null; onGo: (key: string) => void; onClose: () => void }) {
  if (open === "shift") return <ShiftPanel page={page} d={d} onClose={onClose} />;
  if (open === "waiting") return <WaitingPanel page={page} d={d} onClose={onClose} />;
  if (dept) return <DeptPanel of={dept} d={d} rowsHref={rowsHref} onClose={onClose} />;
  return line && <LinePanel line={line} d={d} steps={page.lines.length > 1 ? { keys: page.lines.map((l) => l.line), now: line.line, onGo } : undefined} onClose={onClose} />;
}
