import Link from "next/link";
import { EmptyState } from "@/components/primitives";
import { CalendarX2 } from "lucide-react";
import { HowCard } from "@/components/flow/HowCard";
import { DayBar } from "@/components/flow/DayBar";
import { TopCounts } from "@/components/flow/TopCounts";
import { Figure, FlowHead, FlowTable, LateDays, StepStrip, type FlowStep } from "@/components/flow/parts";
import { guardTab } from "@/lib/server/auth";
import { daySteps, todayView, type DaySteps, type TodayLine, type TodayView } from "@/lib/server/today";
import { pageDay } from "@/lib/server/pageDay";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import { formatDate, formatDayShort, formatFigure, formatPercent } from "@/lib/domain/format";
import { HELD_LABEL } from "@/lib/domain/orderBoard";
import { LINE_WORD, PRODUCT_LINES, hrefWithLine, type ProductLine } from "@/lib/domain/lines";
import { traceHref } from "@/lib/domain/links";
import { TO_LOG_ROWS_HOW } from "@/lib/tracking/closingFeed";
import { LOOK_HOW } from "@/lib/tracking/logReview";
import { papersHow } from "@/lib/tracking/papersNudge";

export const metadata = { title: "Today — ATC" };
export const dynamic = "force-dynamic";

const LINE_NAME: Record<ProductLine, string> = { TR: "Transformers", LV: "LV panels", MB: "Meter boxes" };
const s = (n: number) => (n === 1 ? "" : "s");

/** What is missing, a department once with its shifts: "Bending LV/MB day, USS/MB Painting day and night". */
function missingWords(p: NonNullable<DaySteps["papers"]>): string {
  const by = new Map<string, string[]>();
  for (const m of p.missing) by.set(m.dept, [...(by.get(m.dept) ?? []), m.shift.toLowerCase()]);
  return [...by].map(([dept, shifts]) => `${dept} ${[...new Set(shifts)].join(" and ")}`).join(", ");
}

/** A link to a screen that opens on its own last day, not on the newest: the day is always named. */
const named = (href: string, d: PageDay) => dayHref(`${href}${href.includes("?") ? "&" : "?"}day=${d.day}`, d);

function stepsOf(x: DaySteps, d: PageDay): FlowStep[] {
  const kind = (k: string) => x.rows.kinds.find((q) => q.kind === k)?.count ?? 0;
  const part = kind("Not a plan part"), map = kind("Missing from a parts map");
  const why = [part && `${formatFigure(part)} ${part === 1 ? "is" : "are"} not a plan part`, map && `${formatFigure(map)} miss${map === 1 ? "es" : ""} a parts map`].filter(Boolean).join(", ");
  const { status, blocked, warnings } = x.report;
  return [
    { label: "Papers", done: !!x.papers && x.papers.missing.length === 0, href: named("/records", d), link: "See the missing papers", how: x.papers ? papersHow(x.papers) : undefined,
      figure: x.papers ? `${x.papers.received} of ${x.papers.expected} in` : "Not known", detail: !x.papers ? "The day has no papers yet" : x.papers.missing.length ? `Missing: ${missingWords(x.papers)}` : "Every paper is in" },
    { label: "Rows to check", done: x.rows.look === 0, href: named("/records", d), link: "Check them by reason", how: LOOK_HOW,
      figure: `${formatFigure(x.rows.look)} of ${formatFigure(x.rows.total)}`, detail: x.rows.look === 0 ? "Nothing needs a look" : why || x.rows.kinds.slice(0, 2).map((k) => `${formatFigure(k.count)} ${k.kind.toLowerCase()}`).join(", ") },
    { label: "Report", done: status === "Ready", href: named("/reports", d), link: "Look at it and export",
      figure: blocked ? `Blocked, ${formatFigure(blocked)} to fix` : warnings ? `Ready, ${formatFigure(warnings)} warning${s(warnings)}` : "Ready", detail: blocked ? "Fix what blocks it before sending" : "Nothing blocks sending it" },
    { label: "Handover", done: x.toLog === 0, href: dayHref("/handover", d), link: x.toLog ? "Log them" : "Open the handover", how: TO_LOG_ROWS_HOW,
      figure: x.toLog ? `${formatFigure(x.toLog)} row${s(x.toLog)} to log` : "Nothing to log", detail: x.toLog ? "Made and handed over, not yet on the closing log" : "The closing log holds everything handed over" },
  ];
}

/** A line's piles in a sentence, for a phone. */
const pilesWords = (l: TodayLine) => l.piles.filter((p) => p.key !== "done" && (p.qty ?? 0) > 0).map((p) => `${formatFigure(p.qty!)} ${p.label}`).join(", ");

function LineRow({ l, d }: { l: TodayLine; d: PageDay }) {
  const orders = dayHref(hrefWithLine("/orders", l.line), d);
  const top = Math.max(1, l.target ?? 0, ...l.trend.map((p) => Math.max(p.made ?? 0, p.target ?? 0)));
  const plot = 46; // the bars' room over the day's number
  const met = l.made !== null && (l.target === null || l.made >= l.target);
  return (
    <div className="fl-line">
      <div className="fl-line-name">
        <h3>{LINE_NAME[l.line]}</h3>
        <div className="fl-muted"><Link className="hover:underline" href={orders}>{formatFigure(l.open)} open MOs</Link>, <HowCard label="Planned" how={l.pilesHow}>{formatFigure(l.planned)} planned</HowCard></div>
      </div>
      <div className="fl-line-body">
        <div className="fl-piles">
          {l.piles.map((p) => p.qty === null
            ? <div key={p.key} className="fl-pile"><div className="fl-fig fl-muted">–</div><div className="fl-pile-label">{p.label}</div></div>
            : (
              <Link key={p.key} className="fl-pile" href={orders}>
                <div className={`fl-fig ${p.key === "done" ? "fl-made" : ""}`}>{formatFigure(p.qty)}</div>
                <div className="fl-pile-label">{p.label}</div>
                {p.note && <div className="fl-pile-note">{p.note}</div>}
              </Link>
            ))}
        </div>
        <div className="fl-linebar" aria-hidden>
          {l.piles.filter((p) => (p.qty ?? 0) > 0).map((p) => <span key={p.key} data-pile={p.key} style={{ flex: `${p.qty} 1 0` }} />)}
        </div>
        <Link className="fl-muted sm:hidden" href={orders}>{pilesWords(l)}{l.piles.filter((p) => p.note).map((p) => <span key={p.key} className="fl-pile-note block">{p.note}</span>)}</Link>
      </div>
      <div className="fl-line-day">
        <div className="fl-line-made">
          <div className={`fl-fig ${l.made === null ? "fl-muted" : met ? "fl-made" : "fl-warn"}`}>{l.made === null ? "–" : <HowCard label={`${LINE_NAME[l.line]} made`} how={l.madeHow}>{formatFigure(l.made)}</HowCard>}</div>
          <div className="fl-pile-label">{l.made === null ? "no papers" : "made"}</div>
          <div className="fl-small fl-muted">{l.target === null ? "no target" : `target ${formatFigure(l.target)}`}</div>
        </div>
        <div className="fl-days" role="img" aria-label={`Last 7 days: ${l.trend.map((p) => `${formatDate(p.day)} ${p.made === null ? "not recorded" : formatFigure(p.made)}`).join(", ")}`}>
          {l.trend.map((p) => (
            <span key={p.day} className="fl-day" data-met={(p.made !== null && (p.target === null || p.made >= p.target)) || undefined} data-on={p.day === d.day || undefined} title={`${formatDate(p.day)}: ${p.made === null ? "not recorded" : `${formatFigure(p.made)} made`}${p.target === null ? "" : `, target ${formatFigure(p.target)}`}`}>
              {!!p.made && <i style={{ height: Math.max(2, (p.made / top) * plot) }} />}{Number(p.day.slice(8))}
            </span>
          ))}
          {!!l.target && <span className="fl-days-target" style={{ bottom: 16 + (l.target / top) * plot }} />}
        </div>
      </div>
    </div>
  );
}

function Late({ v, d }: { v: TodayView["late"]; d: PageDay }) {
  const lines = PRODUCT_LINES.filter((l) => v.byLine[l] > 0), top = v.held[0]?.count ?? 1;
  const line = lines[0] ?? "TR";
  const lateAt = (l: ProductLine, held: string) => dayHref(`${hrefWithLine("/orders", l)}&late=1#g-${held}`, d);
  const where = lines.length === 1 ? `All ${LINE_WORD[line]}` : lines.map((l) => `${formatFigure(v.byLine[l])} ${LINE_WORD[l]}`).join(", ");
  if (!v.total) return <section className="fl-main fl-section"><FlowHead title="No late orders" sub="Every open order is inside its due day" /></section>;
  return (
    <section className="fl-main fl-section">
      <FlowHead title={`${formatFigure(v.total)} late order${s(v.total)}, by what holds them`} sub={where} />
      <div className="fl-counts">
        {v.held.map((h) => (
          <div key={h.key} className="fl-count">
            <div className="fl-fig-md">{formatFigure(h.count)}</div>
            <i aria-hidden style={{ "--share": `${(h.count / top) * 100}%` } as React.CSSProperties} />
            <div className="fl-small">
              {/* a station late on several lines links each line to its own orders */}
              {h.lines.length === 1 ? <Link href={lateAt(h.lines[0].line, h.key)}>{h.label}</Link> : <>{h.label}: {h.lines.map((l, i) => <span key={l.line}>{i > 0 && ", "}<Link href={lateAt(l.line, h.key)}>{formatFigure(l.count)} {l.line}</Link></span>)}</>}
            </div>
          </div>
        ))}
      </div>
      <FlowHead small title="Closest to finished" sub="Clear these first" />
      <FlowTable label="Late orders closest to finished">
        <thead><tr><th>Order</th><th>Left</th><th>Late</th><th>Held at</th><th>Last note</th></tr></thead>
        <tbody>
          {v.closest.map((o) => (
            <tr key={`${o.line}|${o.mo}`}>
              <td><Link className="fl-order" href={dayHref(traceHref({ mo: o.mo, line: o.line }), d)}>{o.mo}</Link><span className="fl-sub">{o.bom}{o.kva && `, ${o.kva}${o.line === "TR" ? " kVA" : ""}`}</span></td>
              <td>{formatFigure(o.left)} of {formatFigure(o.required)}{o.progress !== null && <span className="fl-sub" title="Over every component and stage of the order">{formatPercent(o.progress)} of its work made</span>}</td>
              <td><LateDays days={o.daysLate} /></td>
              <td>{o.heldPart ? `${o.heldPart}, ${HELD_LABEL[o.held].toLowerCase()}` : HELD_LABEL[o.held]}</td>
              <td>{o.note}{o.says && <span className="fl-sub fl-warn fl-strong">Note says done, {formatFigure(o.left)} still open</span>}</td>
            </tr>
          ))}
        </tbody>
      </FlowTable>
    </section>
  );
}

function Side({ v, d }: { v: TodayView; d: PageDay }) {
  const top = v.late.reasons[0]?.count ?? 1, sh = v.shift;
  return (
    <div className="fl-side">
      {v.late.reasons.length > 0 && (
        <section className="fl-section">
          <FlowHead title="Why they are late" />
          <div className="fl-reasons">
            {v.late.reasons.map((r) => [<span key={r.reason}>{r.reason}</span>, <i key={`${r.reason}b`} aria-hidden style={{ "--share": `${(r.count / top) * 100}%` } as React.CSSProperties} />, <b key={`${r.reason}n`}>{formatFigure(r.count)}</b>])}
          </div>
        </section>
      )}
      <section className="fl-section">
        <FlowHead title="The shift" />
        {sh ? (
          <div className="fl-figs">
            <Figure md value={formatFigure(sh.present)} label="present" how={sh.how.present} />
            <Figure md value={formatFigure(sh.absent)} label="absent" how={sh.how.absent} />
            <Figure md value={sh.stopHours === null ? "–" : `${formatFigure(sh.stopHours)} h`} label={d.shift === "full" ? "machine stops" : "machine stops, whole day"} how={sh.how.stops} />
            <Figure md value={formatFigure(sh.machines)} label="machines working" how={sh.how.machines} />
            <Figure md value={formatFigure(sh.supplied)} label="pieces to Area 2" how={sh.how.supplied} />
            <Figure md value={formatFigure(sh.manHours)} label="man-hours" how={sh.how.manHours} />
          </div>
        ) : <p className="fl-muted">No paper is recorded on this day yet.</p>}
      </section>
    </div>
  );
}

/** Today (#1256): the day's four steps, where the work is waiting on each line, the late orders and the shift. */
export default async function TodayPage({ searchParams }: { searchParams: Promise<{ day?: string; shift?: string }> }) {
  await guardTab("/today");
  const d = await pageDay(await searchParams);
  const [steps, v] = await Promise.all([daySteps(d.day, d.shift), todayView(d.day, d.shift)]);
  return (
    <div className="fl-page">
      <DayBar d={d} /><TopCounts d={d} />
      <div className="fl-bar"><h1>{d.day === d.today ? "Today" : "The day"}, {formatDayShort(d.day)}</h1>{d.day !== d.today && <span className="fl-muted">{d.day === d.newest ? `The last day with papers. Nothing is recorded for ${formatDayShort(d.today)} yet.` : "An older day, as it was recorded."}</span>}</div>
      <StepStrip label="The day's steps" steps={stepsOf(steps, d)} />
      {!v ? <EmptyState icon={CalendarX2} title="No tracking data yet" hint="The figures show once the plans and papers are in." /> : <>
        <section className="fl-section">
          <FlowHead title="Where the work is waiting" sub="Open plans, in whole units, by the station each unit needs next" end={<Link className="fl-link" href={dayHref("/orders", d)}>Open the orders</Link>} />
          <div className="fl-ruled">{v.lines.map((l) => <LineRow key={l.line} l={l} d={d} />)}</div>
        </section>
        <div className="fl-split"><Late v={v.late} d={d} /><Side v={v} d={d} /></div>
      </>}
    </div>
  );
}
