"use client";

import { Suspense, use, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Link, Loading, Notice, Status, useToast } from "hadi-ui";
import { tickNoProduction } from "@/app/records/noProductionActions";
import { askOfPaper, sayOfPaper } from "@/app/today/actions";
import { lineColor } from "@/components/pages/report/look";
import { LINE_DRAWN, LineSign, workDrawing } from "@/components/pages/PartSign";
import { useViewHref } from "@/components/pages/records/RecordsViews";
import { DayBars, Gauge, Slots, Tile, TileBars, Tiles } from "@/components/pages/Tile";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { LINE_NAME, screenLineOf } from "@/lib/domain/lines";
import { plansHref } from "@/lib/domain/links";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import { MARK_LINE, deptLabel, noLineSaid, type MarkLine } from "@/lib/domain/paperCells";
import type { TodayPage as Feed } from "@/lib/server/todayPage";
import { machineToLookAt, standing, type DayGlance } from "@/lib/tracking/dayGlance";
import { reviewCounts } from "@/lib/tracking/logReview";
import { ANSWER_SAID, type PaperAnswer } from "@/lib/domain/paperAnswers";
import type { ShiftName } from "@/lib/tracking/intake";
import { perDay, roadsTitle } from "@/lib/tracking/planRoads";
import type { LogEntry } from "@/lib/tracking/recordingLog";
import { OUTSIDE, OUTSIDE_LABEL, outsideOf } from "@/lib/tracking/rowPlaces";

const some = (n: number, one: string, many = `${one}s`) => `${formatFigure(n)} ${n === 1 ? one : many}`;
/** A department's paper with the lines it is for: the two shops name some of their departments alike. */
const deptName = (dept: string) => `${deptLabel(dept)}${/ TX$|^Transformer/i.test(dept) ? " TR" : /LV|MB|USS/i.test(dept) ? " LV/MB" : ""}`;
const hours = (h: number) => `${formatFigure(Math.round(h * 100) / 100)} h`;
/** Before "Show more". */
const SHOWN = 4, ASKED = 2;

/** The late orders and the month: here with the page, or on their way. */
export type GlanceSoon = { is: DayGlance | null } | Promise<DayGlance | null>;
/** The head of Today: what asks, one drawing each. Late orders and the month follow the page; the papers, the machines and
 *  what is recorded right stand with it. */
export function DayCards({ page, glance, d, rows, look, canAnswer, floor, onMachine }: { page: Feed; glance: GlanceSoon; d: PageDay; rows: readonly LogEntry[]; look: readonly LogEntry[]; canAnswer: boolean; floor: boolean; onMachine: (key: string) => void }) {
  const href = useViewHref(), kinds = reviewCounts(look).kinds, outside = OUTSIDE.map((k) => ({ k, n: rows.filter((e) => outsideOf(e) === k).length }));
  const nobody = page.noAttendance.map((a) => `${deptName(a.dept)}, ${a.shift.toLowerCase()}`), off = outside.reduce((n, x) => n + x.n, 0);
  const machine = machineToLookAt(page.machines), stood = standing(page.machines), people = page.shift;
  return (
    <Tiles label="The day at a glance">
      {page.lines.length > 0 && <Suspense fallback={<><Tile size="tall" title="Late orders"><Loading rows={5} label="Reading the late orders" /></Tile><Tile size="wide" title="The month"><Loading rows={3} label="Reading the plans" /></Tile></>}><GlanceCards of={glance} d={d} /></Suspense>}
      <Papers page={page} d={d} canAnswer={canAnswer} wide={!machine} />
      {machine && <Tile sign={workDrawing(machine.machine, machine.centre)} title={`${machine.machine}, last 7 days`} note={`Usual day ${formatFigure(Math.round(machine.usual!))} pieces`} action={<Button onClick={() => onMachine(machine.key)}>See its days</Button>}>
        <DayBars line={machine.usual!} days={machine.days.slice(-7).map((x) => ({ day: x.day, value: x.pieces, low: x.far === "under" }))} />
      </Tile>}
      {floor && <Tile size="small" sign={stood.machines[0] ? workDrawing(stood.machines[0].machine) : "press"} title={page.stopsUnread ? "Machine stops" : stood.machines.length ? "Machines that stood" : "No machine stood"} note={page.stopsUnread ? "They could not be read just now" : stood.machines.length ? `${hours(stood.hours)} in 7 days` : "In the last 7 days"} action={<Link href={href("stops", { span: "7", shift: "" })}>See the stops</Link>}>
        {stood.machines.length > 0 && <TileBars tone="warning" says={hours} items={stood.machines.slice(0, SHOWN).map((m) => ({ key: m.key, label: m.machine, value: m.hours }))} />}
      </Tile>}
      <Tile size="small" asks={look.length > 0} title={!rows.length ? "No row is recorded yet" : look.length ? `${formatFigure(look.length)} ${look.length === 1 ? "row needs" : "rows need"} an answer` : `${rows.length === 1 ? "The row is" : `All ${formatFigure(rows.length)} rows are`} answered`} note={look.length ? `Of ${some(rows.length, "row")}. The paper opens beside the row` : undefined}
        action={rows.length > 0 && (look.length ? <Link href={href("look")}>Answer them</Link> : <Link href={href("rows")}>See the rows</Link>)}>
        {look.length > 0 && <TileBars tone="warning" items={topOf(kinds.map((k) => ({ key: k.kind, label: k.kind, value: k.count })))} />}
      </Tile>
      {floor && <Tile size="small" sign="people" asks={nobody.length > 0} title={nobody.length ? `${some(nobody.length, "shift")} ${nobody.length === 1 ? "has" : "have"} no attendance` : rows.length ? "Every shift has its attendance" : "No attendance yet"} note={nobody.join("; ") || undefined}
        action={<Link href={href("attendance")}>{nobody.length ? "Type it" : "See the people"}</Link>}>
        {people && people.present + people.absent > 0 && <TileBars tone="brand" items={[{ key: "present", label: "Present", value: people.present }, { key: "absent", label: "Absent", value: people.absent, quiet: true }]} />}
      </Tile>}
      <Tile size="small" title={off ? "Work on no order" : "No work on no order"} note={off ? some(off, "row") : undefined} action={<Link href={href("outside")}>Day, 7 days, month</Link>}>
        {off > 0 && <TileBars tone="brand" items={outside.filter((x) => x.n > 0).map((x) => ({ key: x.k, value: x.n, label: <Link href={href("outside", { kind: x.k })}>{OUTSIDE_LABEL[x.k]}</Link> }))} />}
      </Tile>
    </Tiles>
  );
}

/** The most of them named, the rest summed as one, so the bars add up to the title. */
const topOf = (xs: { key: string; label: string; value: number }[]) => (xs.length <= SHOWN ? xs : [...xs.slice(0, SHOWN - 1), { key: "rest", label: "Other", value: xs.slice(SHOWN - 1).reduce((n, x) => n + x.value, 0), quiet: true }]);

/** The late orders and the month's plans, as Orders and Plans say them. */
function GlanceCards({ of, d }: { of: GlanceSoon; d: PageDay }) {
  const g = "is" in of ? of.is : use(of);
  if (!g) return <Tile size="wide" title="The late orders and the plans could not be read"><p>Refresh the page to try again.</p></Tile>;
  const { late, roads } = g, plans = roads.filter((r) => r.state !== "none"), left = plans[0]?.workDays ?? 0;
  return (
    <>
      <Tile size="tall" sign={LINE_DRAWN[late.lines[0]?.line ?? roads[0]?.line ?? "TR"]} title="Late orders" note={late.orders ? `${late.lines.map((l) => (late.lines.length > 1 ? `${LINE_NAME[l.line]} ${formatFigure(l.orders)}` : LINE_NAME[l.line])).join(", ")}, oldest ${some(late.oldest, "day")}` : "None is past its due day"}
        figure={{ value: formatFigure(late.orders), of: late.orders ? `${some(late.units, "unit")} left${late.noReason ? `, ${formatFigure(late.noReason)} with no reason yet` : ""}` : "late", ...(late.orders ? { tone: "danger" } : {}) }}
        foot={late.first && <><b>{late.first.title}: {formatFigure(late.first.orders)} of them</b><small>{some(late.first.units, "unit")} left on those</small></>} action={<Link href={dayHref("/orders", d)}>{late.orders ? "See who to call" : "See the orders"}</Link>}>
        {late.types.length > 0 && <TileBars tone="danger" says={(n) => some(n, "order")} items={late.types.map((t) => ({ key: t.label, label: t.label, value: t.orders, quiet: t.rest }))} />}
      </Tile>
      <Tile size="wide" title={roadsTitle(roads)} note={left > 0 ? `${some(left, "working day")} left` : undefined} action={<Link href={dayHref(plansHref("month"), d)}>See the plans</Link>}>
        {plans.length > 0 && <div className="tile-gauges">{plans.map((r) => (
          <Gauge key={r.line} share={r.planned > 0 ? r.done / r.planned : null} color={lineColor(r.line)}>
            <strong><LineSign line={r.line} size={34} />{LINE_NAME[r.line]}</strong>
            <span>{formatFigure(r.done)} of {formatFigure(r.planned)} made</span>
            {r.state !== "finished" && r.needs !== null && <span data-short={r.state === "short" || undefined}>Needs {perDay(r.needs)} a day{r.pace !== null && `, makes ${perDay(r.pace)}`}</span>}
          </Gauge>
        ))}</div>}
      </Tile>
    </>
  );
}

/** The papers the day owes: a department's, or a machine's that works the shift most days (R025). */
function Papers({ page, d, canAnswer, wide }: { page: Feed; d: PageDay; canAnswer: boolean; /** No machine stands beside it. */ wide: boolean }) {
  const router = useRouter(), toast = useToast(), [all, setAll] = useState(false), [error, setError] = useState(""), [busy, start] = useTransition(), [asked, setAsked] = useState("");
  const owed = page.owed;
  if (!owed) return <Tile size={wide ? "wide" : undefined} title="The papers could not be read" asks><p>Refresh the page to try again.</p></Tile>;
  // a department that hands in a paper for two lines is asked about once
  const depts = [...new Map(owed.missing.map((m) => [`${m.dept}|${m.shift}`, m])).values()].map((m) => ({
    key: `${m.dept}|${m.shift}`, who: m.dept, shift: m.shift, dept: true, line: (m.half ? screenLineOf(m.line) ?? "" : "") as MarkLine, name: deptName(m.dept), coming: owed.coming.some((c) => c.dept === m.dept && c.shift === m.shift),
    // the other line of the department handed its paper in: only this one is asked about
    note: [m.half && `Only its paper of the ${m.line === "MB" ? "meter boxes" : "panels"}`, m.noLine > 0 && noLineSaid(m.noLine), owed.under.filter((u) => u.dept === m.dept && u.shift === m.shift).map((u) => u.machine).join(", ")].filter(Boolean).join(": "),
  }));
  const items = [...depts, ...owed.machines.map((m) => ({ key: `${m.machine}|${m.shift}`, who: m.machine, shift: m.shift, dept: false, line: "" as MarkLine, name: m.machine, coming: m.coming, note: `Worked ${m.worked} of the last ${m.of} ${m.shift === "Day" ? "days" : "nights"}` }))].sort((a, b) => Number(a.coming) - Number(b.coming));
  const quiet = [...owed.quiet.map((q) => ({ ...q, tick: false })), ...page.quiet.map((q) => ({ ...q, tick: true }))].map((q) => ({ ...q, key: `${q.who}|${q.shift}|${q.tick}|${q.line ?? ""}`, line: q.line ?? "", name: q.tick || / TX$|LV|MB|USS/.test(q.who) ? deptName(q.who) : q.who }));
  const shown = all ? items : items.slice(0, ASKED), later = Math.max(0, owed.expected - owed.received - owed.missing.length);
  const run = (key: string, fn: () => Promise<{ ok: true } | { ok: false; error: string }>, said: string, undo: () => void) => { setAsked(key); start(async () => {
    const r = await fn().catch(() => ({ ok: false as const, error: "Not saved: check your connection and try again." }));
    setError(r.ok ? "" : r.error);
    if (r.ok) { toast(said, { undo }); router.refresh(); }
  }); };
  const back = (fn: () => Promise<{ ok: true } | { ok: false; error: string }>) => void fn().catch(() => ({ ok: false as const, error: "Not taken back: check your connection and try again." })).then((r) => { setError(r.ok ? "" : r.error); if (r.ok) router.refresh(); });
  const say = (x: (typeof items)[number], answer: PaperAnswer) => {
    const of = { day: d.day, shift: x.shift, who: x.who }, words = `${x.name}, ${x.shift.toLowerCase()}: ${ANSWER_SAID[answer].button.toLowerCase()}`;
    // a department that made nothing is the engine's own "No production", as on its paper
    if (x.dept && answer === "nowork") run(x.key + answer, () => tickNoProduction({ date: d.day, shift: x.shift, dept: x.who, line: x.line, on: true }), words, () => back(() => tickNoProduction({ date: d.day, shift: x.shift, dept: x.who, line: x.line, on: false })));
    else run(x.key + answer, () => sayOfPaper({ ...of, say: answer }), words, () => back(() => askOfPaper(of)));
  };
  // an answer taken back later on: the paper is asked about again
  const again = (x: { key: string; who: string; shift: ShiftName; line: MarkLine; name: string }, tick: boolean) => {
    const of = { day: d.day, shift: x.shift, who: x.who }, ticked = (on: boolean) => tickNoProduction({ date: d.day, shift: x.shift, dept: x.who, line: x.line, on });
    run(`${x.key}ask`, () => (tick ? ticked(false) : askOfPaper(of)), `${x.name}, ${x.shift.toLowerCase()}: asked about again`, () => back(() => (tick ? ticked(true) : sayOfPaper({ ...of, say: items.some((i) => i.key === x.key) ? "coming" : "nowork" }))));
  };
  return (
    <Tile size={wide ? "wide" : undefined} asks={items.length > 0} title={items.length ? `${some(items.length, "paper")} ${items.length === 1 ? "has" : "have"} not come in` : owed.later.length ? "No paper is owed yet" : owed.expected ? "Every paper is in" : `No paper is expected on ${formatDayShort(d.day)}`} note={owed.expected > 0 && `${formatFigure(owed.received)} of ${formatFigure(owed.expected)} in${depts.length === owed.missing.length ? "" : ", counted by line"}${owed.machines.length ? `, and ${some(owed.machines.length, "machine")} asked about` : ""}`}>
      {owed.expected > 0 && <Slots filled={owed.received} owed={owed.missing.length} later={later} />}
      <ul className="day-asks">
        {shown.map((x) => (
          <li key={x.key}>
            <span><b>{x.name}, {x.shift.toLowerCase()}</b>{x.note && <span className="hd-muted">{x.note}</span>}</span>
            {x.coming && <Status tone="neutral">Coming</Status>}
            {canAnswer && <span className="new-answers"><Button busy={busy && asked === `${x.key}nowork`} onClick={() => say(x, "nowork")}>Did not work</Button>{x.coming ? <Button busy={busy && asked === `${x.key}ask`} onClick={() => again(x, false)}>Not coming</Button> : <Button busy={busy && asked === `${x.key}coming`} onClick={() => say(x, "coming")}>Coming</Button>}</span>}
          </li>
        ))}
      </ul>
      {items.length > ASKED && <button type="button" className="new-link" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show ${formatFigure(items.length - ASKED)} more`}</button>}
      {owed.later.length > 0 && <p className="hd-muted">{some(new Set(owed.later.map((m) => `${m.dept}|${m.shift}`)).size, "paper")} more once {owed.later.some((m) => m.shift === "Day") ? "their shifts are" : "the night shift is"} over</p>}
      {quiet.length > 0 && <details className="day-quiets"><summary>{formatFigure(quiet.length)} did not work</summary><ul className="day-asks">{quiet.map((q) => <li key={q.key}><span><b>{q.name}, {q.shift.toLowerCase()}</b>{q.line && <span className="hd-muted">{MARK_LINE[q.line]}</span>}</span>{canAnswer && <Button busy={busy && asked === `${q.key}ask`} onClick={() => again(q, q.tick)}>Ask again</Button>}</li>)}</ul></details>}
      {error && <Notice tone="danger">{error}</Notice>}
    </Tile>
  );
}
