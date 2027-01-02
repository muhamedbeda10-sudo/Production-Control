"use client";

import { useMemo, useState, useTransition, type CSSProperties } from "react";
import { Ellipsis, Users } from "lucide-react";
import { Badge, Button, DataTable, Dialog, Empty, Field, Link, Menu, Notice, NumberInput, Status, useToast, type Column, type MenuEntry } from "hadi-ui";
import { DataPage } from "hadi-ui/templates";
import { approveDayAction, arrangeQueueAction, moveJobAction, setCrewAction, takeBackDayAction } from "@/app/plans/actions";
import { downloadXlsx } from "@/components/downloadXlsx";
import { DrawnAsk, useDrawn } from "@/components/pages/DrawnFirst";
import { Lanes, type Lane } from "@/components/pages/Lanes";
import { OrderName } from "@/components/pages/OrderName";
import { PlansTabs } from "@/components/pages/plans/PlansTabs";
import { Choices, useChoices } from "@/components/pages/strip/Choices";
import { LineFilter, Strip } from "@/components/pages/strip/Strip";
import { useShown } from "@/components/pages/strip/useShown";
import { useAddress } from "@/components/pages/useAddress";
import { usePrinting } from "@/components/pages/usePrinting";
import { choicesWord } from "@/lib/domain/choices";
import { componentName } from "@/lib/domain/componentName";
import { formatDayShort, formatFigure, formatPercent } from "@/lib/domain/format";
import { LINE_NAME, lineParam, type ProductLine } from "@/lib/domain/lines";
import { plansHref, traceHref } from "@/lib/domain/links";
import type { Job, Placed, ResourcePlan } from "@/lib/domain/machinePlan";
import { amountWords, crewWords, doWord, noDayWords, planSays, isHeld, loadTone, PLAN_STAGES, queueAfter, speedWords } from "@/lib/domain/machineWords";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import type { MachinePlanFeed } from "@/lib/server/machinePlan";

const LOST = "Not saved: check your connection, refresh the page and look before trying again.";
const NONE = <span className="hd-muted">–</span>;
type Row = Job & { r: ResourcePlan; turn: number; /** Approved on some day: it stays at the head. */ held: boolean; /** Its place among those not approved, and how many they are. */ place: number; of: number };
type Said = { ok: boolean; error?: string };

/** Plans, Machines (ADR 0153): what each machine and station works on, day by day, at its own speed. The person puts the
 *  jobs in their turn and approves a day; the app proposes the rest. */
export function MachinesPlan({ feed, lines, canPlan, d }: { feed: MachinePlanFeed; lines: readonly ProductLine[]; canPlan: boolean; d: PageDay }) {
  const { plan, next } = feed, [lineRaw, setLine] = useAddress("line"), [allRaw, setAll] = useAddress("all"), [find, setFind] = useAddress("find"), all = allRaw === "1";
  const named = lineParam(lineRaw), line = named && lines.includes(named) ? named : null, [on, setOn] = useChoices("on", plan.resources.map((r) => r.key));
  const [open, setOpen] = useState<"approve" | "back" | "crew" | null>(null), [saving, start] = useTransition(), toast = useToast(), { printing, print } = usePrinting(), [view, setView] = useDrawn("plans.machines");
  const run = (what: () => Promise<Said>, says: string) => start(async () => { const r = await what().catch((): Said => ({ ok: false, error: LOST })); toast(r.ok ? says : r.error ?? LOST); if (r.ok) setOpen(null); });
  const rows = useMemo(() => plan.resources.flatMap((r) => { const ahead = r.jobs.filter(isHeld).length; return r.jobs.flatMap((j, i): Row[] => (lines.includes(j.line) ? [{ ...j, r, turn: i + 1, held: isHeld(j), place: i - ahead, of: r.jobs.length - ahead }] : [])); }), [plan, lines]);
  const needle = find.trim().toLowerCase(), held = (j: Row) => (!line || j.line === line) && (!on.length || on.includes(j.resource)) && (!needle || [j.bom, j.mo, j.component, componentName(j.component)].some((w) => w.toLowerCase().includes(needle)));
  const mine = rows.filter(held), soon = mine.filter((j) => j.noSpeed || j.days.some((n) => n > 0)), shown = all || needle ? mine : soon, after = mine.length - soon.length;
  const one = on.length === 1 ? plan.resources.find((r) => r.key === on[0]) : undefined, i = next ? plan.days.indexOf(next.day) : -1, due = i < 0 ? [] : mine.filter((j) => j.days[i] > 0), isApproved = new Set(feed.approved.map((a) => a.day)), blank = plan.days.findIndex((day) => !isApproved.has(day)), back = feed.approved.at(-1);
  const arrange = (r: ResourcePlan, jobs: Placed[], says: string) => run(() => arrangeQueueAction({ machine: r.key, jobs, version: feed.versions[r.key] ?? 0 }), says);
  const to = (j: Row, place: number, says: string) => arrange(j.r, queueAfter(j.r.jobs.map((x) => ({ ...x, held: isHeld(x) })), j.work, place), says);
  const menu = (j: Row): MenuEntry[] => [
    { label: "First on this machine", disabled: saving || (j.held ? !j.leftParts.length : j.place === 0), onSelect: () => to(j, 0, `First on ${j.resource}`) },
    { label: "One place up", disabled: saving || j.held || j.place === 0, onSelect: () => to(j, j.place - 1, "Moved up") },
    { label: "One place down", disabled: saving || j.held || j.place === j.of - 1, onSelect: () => to(j, j.place + 1, "Moved down") },
    ...(j.may.length > 1 ? ["line" as const, ...j.may.filter((m) => m !== j.resource).map((m) => ({ label: `Move ${j.held ? "what is left " : ""}to ${m}`, disabled: saving || !j.leftParts.length || feed.still.some((s) => s.machine === m), onSelect: () => run(() => moveJobAction({ job: { work: j.work, parts: j.parts }, from: j.resource, to: m }), `First on ${m}`) }))] : []),
  ];
  const columns: Column<Row>[] = [
    { id: "turn", header: "Turn", value: (j) => j.turn, kind: "number", width: 62, pinned: true, filterable: false, cell: (j) => <span title={j.byHand ? "You put it here" : undefined}>{formatFigure(j.turn)}{j.byHand && <b aria-label=", put here by hand"> ✓</b>}</span> },
    { id: "bom", header: "BoM", value: (j) => j.bom || j.mo, width: 175, pinned: true, cell: (j) => <OrderName bom={j.bom} mo={j.mo} href={dayHref(traceHref({ mo: j.mo, line: j.line }), d)} /> },
    { id: "work", header: "Work", value: (j) => `${doWord(j)} ${componentName(j.component)}`, width: 176, cell: (j) => <span className="new-two"><span>{doWord(j)} {componentName(j.component)}</span>{j.partNames && <span className="hd-muted machine-parts" title={j.partNames}>{j.partNames}</span>}</span> },
    { id: "left", header: "Left here", value: (j) => j.amount, kind: "number", width: 98, filterable: false, cell: (j) => <span className="new-two"><span>{amountWords(j.amount, j.unit)}</span>{j.coming > 0 && <span className="hd-muted">{amountWords(j.coming, "units")} on the way</span>}</span> },
    ...plan.days.map((day, n): Column<Row> => ({
      id: `d${n}`, header: formatDayShort(day), group: isApproved.has(day) ? "Approved" : "Proposed", kind: "number", width: isApproved.has(day) ? 92 : 68, filterable: false, sortable: false, now: day === next?.day,
      value: (j) => j.days[n] || null, cell: (j) => (j.days[n] ? <b>{formatFigure(j.days[n])}</b> : n === blank && j.noSpeed ? <span className="hd-muted new-wrap" title="How long it takes here is not known, so it stands on no day.">{noDayWords(j, j.r.stopped)}</span> : NONE),
    })),
    { id: "later", header: "After", value: (j) => j.later || null, kind: "number", width: 69, filterable: false, cell: (j) => (j.later ? formatFigure(j.later) : NONE) },
    { id: "late", header: "Due", value: (j) => j.daysLate, kind: "number", width: 104, cell: (j) => <span className="new-two machine-due">{j.daysLate ? <Status tone="danger">{formatFigure(j.daysLate)} d late</Status> : j.due ? <span>{formatDayShort(j.due)}</span> : NONE}{j.urgent && <Badge>Urgent</Badge>}</span> },
    ...(canPlan && !printing ? [{ id: "act", header: "Do", sortable: false, filterable: false, value: () => null, width: 84, cell: (j: Row) => <Menu align="end" trigger={<Button variant="quiet" icon={<Ellipsis size={18} aria-hidden />} aria-label={`Move ${doWord(j)} ${componentName(j.component)} of ${j.bom || j.mo}`} />} items={menu(j)} /> }] : []),
  ];
  const { onShown, shown: onScreen } = useShown(shown, (j) => j.key);
  const excel = () => downloadXlsx(onScreen().map((j) => ({ Machine: j.resource, Turn: j.turn, BoM: j.bom, Order: j.mo, Line: LINE_NAME[j.line], Work: `${doWord(j)} ${componentName(j.component)}`, Parts: j.partNames, Left: j.amount, Unit: j.unit === "pcs" ? "pieces" : "units", ...Object.fromEntries(plan.days.map((day, n) => [`${formatDayShort(day)}${isApproved.has(day) ? " (approved)" : ""}`, j.days[n] || ""])), After: j.later || "", "Days late": j.daysLate ?? "", Due: j.due ?? "" })), `Machine plan ${plan.days[0]}`, "Machine plan");
  const clear = () => { setLine(""); setOn([]); setFind(""); };
  const says = planSays(next?.day ?? null, new Set(due.map((j) => j.resource)).size, due.length, due.filter((j) => j.daysLate).length, one?.key, !!line || on.length > 0 || !!needle);
  // a machine picked, a word searched or a print is read row by row
  const drawn = view === "drawing" && !on.length && !needle && !printing, heavy = plan.resources.flatMap((r) => { const own = mine.filter((j) => j.resource === r.key); return own.length ? [{ r, own }] : []; });
  const turn = (h: { own: readonly Job[] }) => PLAN_STAGES.indexOf(h.own[0].stage);
  const lanes: Lane[] = [...new Set([...heavy].sort((a, b) => turn(a) - turn(b)).map((h) => h.r.centre))].map((centre) => ({
    key: centre, title: centre, cards: heavy.filter((h) => h.r.centre === centre).sort((a, b) => (b.r.daysToClear ?? 0) - (a.r.daysToClear ?? 0)).map(({ r, own }) => {
      const late = own.filter((j) => j.daysLate).length, known = r.daysToClear !== null, days = Math.ceil(r.daysToClear ?? 0);
      return { key: r.key, bom: r.key, href: dayHref(`${plansHref("machines")}${line ? `&line=${line}` : ""}&on=${encodeURIComponent(choicesWord([r.key]))}`, d), n: known ? days : own.length, word: known ? (days === 1 ? "day of work" : "days of work") : own.length === 1 ? "job" : "jobs", tone: loadTone(r, days), drawn: <LoadDays days={plan.days} load={r.load} approved={isApproved} />,
        says: <><span className={r.stopped ? undefined : "hd-muted"}>{r.stopped ? <b>Stopped since {formatDayShort(r.stopped)}</b> : speedWords(r)}</span><span>{known ? `${formatFigure(own.length)} ${own.length === 1 ? "job" : "jobs"}` : r.stopped ? (own.some((j) => !j.held) ? "No other machine can take it" : "Approved before it stopped") : "Days not known"}{late > 0 && `, ${formatFigure(late)} late`}{known && r.noDays > 0 && `, ${formatFigure(r.noDays)} with no days`}</span></> };
    }),
  }));
  const note = <>{feed.papersTo ? `Counted to the papers of ${formatDayShort(feed.papersTo)}. ` : ""}What is ready now, at each machine&apos;s usual day. Sheet and steel are not in this app, and the transformers&apos; bending is written with their cutting.</>;
  return (
    <>
      <DataPage title={says} strip={<>
        <Strip label="Plans" views={<PlansTabs here="machines" d={d} week={lines.includes("TR")} />}
          line={lines.length > 1 && <LineFilter value={line ?? ""} lines={lines} onPick={setLine} />} filters={<Choices label="Machine" value={on} onChange={setOn} options={plan.resources.map((r) => ({ value: r.key, label: r.key, count: r.jobs.filter((j) => lines.includes(j.line)).length }))} />}
          find={{ label: "Search in the machine plan", placeholder: "BoM, order or component", value: find, onChange: setFind }} on={(line ? 1 : 0) + on.length + (needle ? 1 : 0)} onClear={clear}
          actions={canPlan ? <>{back && <Button disabled={saving} onClick={() => setOpen("back")}>Take back {formatDayShort(back.day)}</Button>}{next && next.jobs > 0 && <Button variant="main" disabled={saving} onClick={() => setOpen("approve")}>Approve {formatDayShort(next.day)}</Button>}</> : undefined}
          print={{ run: print, off: !shown.length }} excel={{ run: excel, off: !shown.length }} />
        <DrawnAsk question={says} view={drawn ? "drawing" : "table"} onView={(v) => { setView(v); if (v === "drawing") { setOn([]); setFind(""); } }} />
        <div className="plan-head"><span className="hd-muted">{feed.last && <span><Link href={dayHref(`${plansHref("machines")}&went=${feed.last.day}`, d)}>{formatDayShort(feed.last.day)}: {formatFigure(feed.last.met)} of {formatFigure(feed.last.planned)} jobs done{feed.last.waits > 0 && `, ${formatFigure(feed.last.waits)} wait for papers`}</Link></span>}{feed.approved.map((a) => <span key={a.day}><Link href={dayHref(`${plansHref("machines")}&went=${a.day}`, d)}>{formatDayShort(a.day)} is approved</Link></span>)}{feed.still.length > 0 && <Status tone="danger">Standing still: {feed.still.map((s) => `${s.machine} since ${formatDayShort(s.since)}`).join(", ")}</Status>}{plan.nowhere.length > 0 && <span>{formatFigure(plan.nowhere.length)} {plan.nowhere.length === 1 ? "job has" : "jobs have"} no machine on the route</span>}{feed.idle.length > 0 && !on.length && !needle && !line && <span>No work in this plan: {feed.idle.join(", ")}</span>}</span></div>
      </>}
        table={drawn ? <div className="drawn machine-plan" data-view="drawing"><Lanes label={says} lanes={lanes} few={99} /><p className="lanes-foot hd-muted">{note}</p></div> : <div className="new-list machine-plan">
          <DataTable fill={!printing} full onShown={onShown} label={says} name="machine-plan" phone="cards" noun={{ one: "job", other: "jobs" }} columns={columns} rows={shown} rowKey={(j) => j.key} rowTone={(j) => (j.daysLate ? "danger" : undefined)}
            toolbar={<>{after > 0 && <Button aria-pressed={all} onClick={() => setAll(all ? "" : "1")}>{all ? "These days alone" : `${formatFigure(after)} more after these days`}</Button>}
              {canPlan && one && <><Button icon={<Users size={16} aria-hidden />} onClick={() => setOpen("crew")}>Crew of {one.key}</Button>{one.byHand > 0 && <Button disabled={saving} onClick={() => arrange(one, [], "Back to the app's order")}>Back to the app&apos;s order</Button>}</>}</>}
            groupBy={{ key: (j) => j.resource, narrowed: needle || line || on.join(",") || false, head: (key) => <Head r={plan.resources.find((r) => r.key === key)!} days={plan.days} at={i} /> }}
            empty={needle || line || on.length ? <Empty title="No job matches these filters" action={<Button onClick={clear}>Clear the filters</Button>} /> : <Empty title="No machine has work to start">It shows once an order has something ready to cut, bend or weld.</Empty>}
            note={note} />
        </div>} />
      {open === "approve" && next && <Dialog open onClose={() => setOpen(null)} title={`Approve ${formatDayShort(next.day)}?`} actions={<><Button disabled={saving} onClick={() => setOpen(null)}>Cancel</Button><Button variant="main" busy={saving} onClick={() => run(() => approveDayAction({ day: next.day, stamp: next.stamp }), `${formatDayShort(next.day)} is approved`)}>Approve the day</Button></>}>
        <p>{formatFigure(next.jobs)} jobs stay as they stand now, on all the lines and machines. What comes later goes on the days after it.</p>
        {!!feed.last?.waits && <Notice tone="warning">{formatFigure(feed.last.waits)} jobs of {formatDayShort(feed.last.day)} wait for papers that are not in. What they do not show yet counts as made.</Notice>}
        {feed.still.length > 0 && <Notice tone="warning">Standing still: {feed.still.map((s) => s.machine).join(", ")}.</Notice>}
      </Dialog>}
      {open === "back" && back && <Dialog open onClose={() => setOpen(null)} title={`Take back ${formatDayShort(back.day)}?`} actions={<><Button disabled={saving} onClick={() => setOpen(null)}>Cancel</Button><Button variant="main" busy={saving} onClick={() => run(() => takeBackDayAction({ day: back.day }), `${formatDayShort(back.day)} is planned again`)}>Take it back</Button></>}>
        <p>The day is planned again from what is left now{back.by ? `. ${back.by} approved it` : ""}. What was approved stays in Change history.</p>
      </Dialog>}
      {open === "crew" && one && <Crew r={one} saving={saving} onClose={() => setOpen(null)} onSave={(day, night) => run(() => setCrewAction({ machine: one.key, day, night }), "The crew is kept")} />}
    </>
  );
}

/** How full a machine is on each of the days, a bar a day. */
function LoadDays({ days, load, approved }: { days: readonly string[]; load: readonly number[]; approved: ReadonlySet<string> }) {
  return <span className="load-days" role="img" aria-label={days.map((day, n) => `${formatDayShort(day)} ${formatPercent(Math.min(1, load[n] ?? 0))} full${approved.has(day) ? ", approved" : ""}`).join(", ")}>{days.map((day, n) => <span key={day}><i style={{ "--part": `${Math.min(1, load[n] ?? 0) * 100}%` } as CSSProperties} /><small>{formatDayShort(day).split(" ")[0]}{approved.has(day) && " ✓"}</small></span>)}</span>;
}

/** A machine over its jobs: how full the day is, its speed, its crew, and what stands in its way. */
function Head({ r, days, at }: { r: ResourcePlan; days: readonly string[]; /** The day that waits for its approval. */ at: number }) {
  const crew = crewWords(r.crew);
  return <span className="new-day-head"><b>{r.key}</b>{r.stopped ? <Status tone="danger">Stopped since {formatDayShort(r.stopped)}</Status> : r.gone ? <Status tone="warning">Not in the machine list</Status> : at >= 0 && <span>{formatDayShort(days[at])} {formatPercent(Math.min(1, r.load[at] ?? 0))} full</span>}
    <span className="hd-muted">{speedWords(r)}</span>{crew && <span className="hd-muted">{crew}</span>}{r.daysToClear !== null && r.daysToClear > 0 && <span className="hd-muted">{formatFigure(Math.ceil(r.daysToClear))} {Math.ceil(r.daysToClear) === 1 ? "day" : "days"} of work{r.noDays > 0 && `, ${formatFigure(r.noDays)} ${r.noDays === 1 ? "job" : "jobs"} with no days`}</span>}{r.byHand > 0 && <span className="hd-muted">{formatFigure(r.byHand)} in your order</span>}</span>;
}

function Crew({ r, saving, onClose, onSave }: { r: ResourcePlan; saving: boolean; onClose: () => void; onSave: (day: number | null, night: number | null) => void }) {
  const [day, setDay] = useState(r.crew.day), [night, setNight] = useState(r.crew.night), dirty = day !== r.crew.day || night !== r.crew.night;
  return <Dialog open onClose={onClose} dirty={dirty} title={`Crew of ${r.key}`} actions={<><Button disabled={saving} onClick={onClose}>Cancel</Button><Button variant="main" busy={saving} onClick={() => onSave(day, night)}>Keep it</Button></>}>
    <form className="ask-form" onSubmit={(e) => { e.preventDefault(); onSave(day, night); }}>
      <Field label="People by day"><NumberInput min={0} max={99} value={day} disabled={saving} onChange={setDay} /></Field>
      <Field label="People by night"><NumberInput min={0} max={99} value={night} disabled={saving} onChange={setNight} /></Field>
      <button type="submit" hidden />
    </form>
  </Dialog>;
}
