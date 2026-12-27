"use client";

import dynamic from "next/dynamic";
import { Fragment, type ReactNode } from "react";
import { ChartColumn, Clock, Download, FileImage, ListFilter } from "lucide-react";
import { Beside, Button, DataTable, Empty, Notice, PageBar, Section, Status, useMedia, type Column, type RingOf } from "hadi-ui";
import { Page } from "@/components/pages/Page";
import { QuietHead } from "@/components/pages/QuietHead";
import { useRowRing } from "@/components/pages/rowRing";
import { useOpen } from "@/components/pages/panel/useOpen";
import { useAddress } from "@/components/pages/useAddress";
import { machineRowsAt } from "./machineRowsAt";
import { useViewHref } from "@/components/pages/records/RecordsViews";
import { useRecords } from "@/components/pages/records/useRecords";
import { formatFigure } from "@/lib/domain/format";
import { LINE_NAME, type ProductLine } from "@/lib/domain/lines";
import type { PageDay } from "@/lib/domain/pageDay";
import type { TodayPage as Feed } from "@/lib/server/todayPage";
import type { DeptDayRow } from "@/lib/tracking/dayDepts";
import { machinesTitle, rowMachine, type DayMachine } from "@/lib/tracking/dayMachines";
import { DayCards } from "./DayCards";
import { DayTabs } from "./DayTabs";
import { FINISHED, finishedWords, mostWords, outsideWords, shareWords, STATE } from "./dayWords";

// what a press opens comes with its first use (docs/performance.md 3)
const DeptPanel = dynamic(() => import("./DayPanels").then((m) => m.DeptPanel), { ssr: false });
const LinePanel = dynamic(() => import("./DayPanels").then((m) => m.LinePanel), { ssr: false });
const ShiftPanel = dynamic(() => import("./DayPanels").then((m) => m.ShiftPanel), { ssr: false });
const WaitingPanel = dynamic(() => import("./DayPanels").then((m) => m.WaitingPanel), { ssr: false });
const MachinePanel = dynamic(() => import("./MachinePanel").then((m) => m.MachinePanel), { ssr: false });

const NONE = <span className="hd-muted">–</span>;
const hours = (h: number) => `${formatFigure(Math.round(h * 10) / 10)} h`;
const percent = (x: number) => { const n = Math.round(x * 100); return `${n > 0 ? "+" : n < 0 ? "−" : ""}${formatFigure(Math.abs(n))}%`; };

/** Today (#1326, ADR 0141): is the day recorded right, and what did each machine make. The cards ask, the machines stand
 *  against their usual day, and under them what the day added up to. */
export function TodayPage({ page, d, canAnswer, records, floor }: { page: Feed; d: PageDay; canAnswer: boolean; records: boolean; floor: boolean }) {
  const r = useRecords(page.feed, d), href = useViewHref(), [open, setOpen] = useAddress("open"), [every, setEvery] = useAddress("machines");
  const goTo = useOpen(), phone = useMedia("(max-width: 640px)");
  const live = r.rows.filter((e) => !e.voided), quiet = page.machines.filter((m) => m.state === "none"), machines = every === "all" ? page.machines : page.machines.filter((m) => m.state !== "none");
  const line = page.lines.find((l) => l.line === open), dept = pickedDept(page, open), machine = open.startsWith("m:") ? page.machines.find((m) => m.key === open.slice(2)) : undefined, waiting = page.waiting.reduce((n, w) => n + w.pieces, 0);
  const close = () => setOpen(""), toggle = (key: string) => setOpen(open === key ? "" : key);
  // the ring of a machine: what its row and its panel offer; the table holds the whole day, so its rows are not of a shift
  useRowRing((row): RingOf | null => {
    const key = row.querySelector("[data-machine]")?.getAttribute("data-machine"), m = key ? page.machines.find((x) => x.key === key) : undefined;
    if (!m) return null;
    const size = 18, go = (view: "rows" | "stops", more: Record<string, string>) => () => goTo(href(view, more)), at = machineRowsAt(m), none = m.pieces === null ? "It wrote nothing on this day" : undefined;
    const paper = [...page.feed.entries, ...page.feed.extra].find((e) => !e.voided && e.recording !== null && rowMachine(e)?.toLowerCase() === m.key.toLowerCase())?.recording ?? null;
    return { kind: m.station ? "Station" : "Machine", name: m.machine, mark: row, items: [
      { id: "open", label: "Its days", icon: <ChartColumn size={size} />, says: "Day by day against its usual day", off: open === `m:${m.key}` ? "They are open" : undefined, run: () => setOpen(`m:${m.key}`) },
      { id: "rows", label: "Rows of the day", icon: <ListFilter size={size} />, says: "What its papers wrote, a row a part", off: none, run: go("rows", { ...at, day: d.day, shift: "" }) },
      { id: "photo", label: "Its paper", icon: <FileImage size={size} />, says: "The photo beside its rows", off: none ?? (paper === null ? "It has no photo" : undefined), run: go("rows", { day: d.day, paper: String(paper), shift: "" }) },
      { id: "stops", label: "Its stops", icon: <Clock size={size} />, says: "The last seven days", off: !floor ? "Your account does not see the stops" : m.station ? "A station has no stops of its own" : undefined, run: go("stops", { q: m.machine, span: "7", shift: "" }) },
    ] };
  });
  const panel = machine ? <MachinePanel key={machine.key} m={machine} day={d.day} floor={floor} stopsUnread={page.stopsUnread} photos={r.photos} waits={page.feed.waits} onClose={close}
      rows={[...page.feed.entries, ...page.feed.extra].filter((e) => !e.voided && rowMachine(e)?.toLowerCase() === machine.key.toLowerCase())} stops={page.stops.filter((s) => s.machine.replace(/\s*\(.*\)\s*$/, "").trim().toLowerCase() === machine.key.toLowerCase())}
      steps={{ keys: machines.map((m) => `m:${m.key}`), now: open, onGo: setOpen }} />
    : open === "shift" ? <ShiftPanel page={page} d={d} onClose={close} /> : open === "waiting" ? <WaitingPanel page={page} d={d} onClose={close} />
    : dept ? <DeptPanel of={dept} d={d} rowsHref={records && dept.share.rows ? href("rows", { lineOf: dept.line, ...dept.share.rows }) : null} onClose={close} />
    : line ? <LinePanel line={line} d={d} steps={page.lines.length > 1 ? { keys: page.lines.map((l) => l.line), now: line.line, onGo: setOpen } : undefined} onClose={close} /> : undefined;
  const excel = () => void import("./dayExcel").then((m) => m.dayExcel(page, d.day));
  return (
    <Beside name="today" panel={panel}>
      <Page>
        <QuietHead>Is the day recorded right, and what did each machine make?</QuietHead>
        <PageBar label="Today: parts" views={<DayTabs here="machines" records={records} floor={floor} />} actions={<Button className="new-wide-only" icon={<Download size={16} aria-hidden />} onClick={excel}>Excel</Button>} />
        <div className="new-today">
          {records && <DayCards page={page} d={d} rows={live} look={live.filter(r.needsLook)} canAnswer={canAnswer} floor={floor} />}
          {r.error && <Notice tone="danger">{r.error}</Notice>}
          {records && (
            <Section title={machinesTitle(page.machines)} note="Pieces as the papers write them, the whole day. The mark in the bar is its usual day">
              {page.stopsUnread && <Notice tone="warning">The machine stops could not be read just now, so no machine that stood is named. Refresh the page to try again.</Notice>}
              <DataTable label="Machines of the day" name="today-machines" zoom={false} pageSize={100} noun={{ one: "row", other: "rows" }} phone="cards" columns={phone ? machineColumns(floor).filter((c) => PHONE.has(c.id)) : machineColumns(floor)} rows={machines} rowKey={(m) => `m:${m.key}`} rowTone={(m) => (m.state === "little" ? "danger" : undefined)} openKey={open || null} onOpen={(m) => toggle(`m:${m.key}`)}
                empty={<Empty title="Nothing is written on this day">The machines show once the papers are recorded.</Empty>} />
              {quiet.length > 0 && <button type="button" className="new-link day-quiet" onClick={() => setEvery(every === "all" ? "" : "all")}>{every === "all" ? "Leave out those that wrote nothing" : `${formatFigure(quiet.length)} more wrote nothing: ${quiet.slice(0, 6).map((m) => m.machine).join(", ")}${quiet.length > 6 ? "…" : ""}`}</button>}
            </Section>
          )}
          <Section title="What the day added up to" note={`Whole units against the target${d.shift === "full" ? "" : `, ${d.shift} shift`}. Press a figure for its components`} end={<span className="new-answers">{waiting > 0 && <Button aria-pressed={open === "waiting"} onClick={() => toggle("waiting")}>{formatFigure(waiting)} pieces wait for another part</Button>}<Button aria-pressed={open === "shift"} onClick={() => toggle("shift")}>The shift in figures</Button></span>}>
            <DataTable label="What the day added up to" zoom={false} phone="cards" rows={page.lines.length ? [...page.depts, FINISHED] : []} empty={<Empty title="No line is shown to this account">They show with the right to see a line and its orders.</Empty>} rowKey={(x) => x.key} columns={deptColumns(page, d, open, toggle)} />
          </Section>
        </div>
      </Page>
    </Beside>
  );
}

/** The department's figure a press opened, by its row, its line and its step ("d:cut:LV:bent"). */
function pickedDept(page: Feed, open: string) {
  const [d, row, line, word] = open.split(":"), of = d === "d" ? page.depts.find((x) => x.key === row) : undefined, l = page.lines.find((x) => x.line === line)?.line;
  const share = of && l && of.cells[l].find((c) => c.word === (word ?? "") && c.state === "made");
  return share ? { key: open, label: of.label, line: l, share } : undefined;
}
/** A machine is a card on a phone: what it made and what it asks, the rest in its panel. */
const PHONE = new Set(["machine", "day", "night", "usual", "state"]);
const plain = { sortable: false, filterable: false } as const;
function machineColumns(floor: boolean): Column<DayMachine>[] {
  const figure = (id: "day" | "night", header: string): Column<DayMachine> => ({ id, header, value: (m) => m[id], kind: "number", width: 74, cell: (m) => (m[id] === null ? NONE : formatFigure(m[id])) });
  return [
    { id: "machine", header: "Machine", value: (m) => m.machine, width: 150, pinned: true, cell: (m) => <span className="new-two" data-machine={m.key}><b>{m.machine}</b><span className="hd-muted">{m.station ? "Station" : m.centre}</span></span> },
    figure("day", "Day"), figure("night", "Night"),
    { id: "usual", header: "Its usual day", value: (m) => (m.usual === null ? null : Math.round(m.usual)), kind: "number", width: 105, cell: (m) => (m.usual === null ? NONE : formatFigure(Math.round(m.usual))) },
    { id: "bar", header: "Against its usual", value: (m) => m.diff, width: 110, ...plain, cell: (m) => (m.usual === null ? NONE : <span className="day-bar" data-state={m.state === "little" ? "little" : undefined} aria-hidden><i style={{ inlineSize: `${Math.min(100, ((m.pieces ?? 0) / m.usual) * 50)}%` }} /></span>) },
    { id: "diff", header: "Difference", value: (m) => m.diff, kind: "number", width: 108, cell: (m) => (m.diff === null ? NONE : <b>{percent(m.diff)}</b>) },
    { id: "state", header: "State", value: (m) => STATE[m.state].word, width: 140, cell: (m) => { const s = STATE[m.state]; return s.tone ? <Status tone={s.tone}>{s.word}</Status> : <span className="hd-muted">{s.word}</span>; } },
    { id: "most", header: "Most of what it made", value: (m) => mostWords(m.most) || null, width: 205, ...plain, cell: (m) => <span className="new-wrap">{mostWords(m.most) || "–"}</span> },
    { id: "outside", header: "Outside the orders", value: (m) => outsideWords(m) || null, width: 175, ...plain, cell: (m) => <span className="new-wrap">{outsideWords(m) || "–"}</span> },
    ...(floor ? [{ id: "stood", header: "Stopped, 7 days", value: (m: DayMachine) => m.stood || null, kind: "number" as const, width: 120, cell: (m: DayMachine) => (m.stood ? hours(m.stood) : NONE) }] : []),
  ];
}

const deptKey = (row: string, line: ProductLine, word: string) => `d:${row}:${line}:${word}`;
function deptColumns(page: Feed, d: PageDay, open: string, toggle: (key: string) => void): Column<DeptDayRow>[] {
  const share = (x: DeptDayRow, line: ProductLine): ReactNode => {
    const of = page.lines.find((l) => l.line === line)!;
    if (x.key === "finished") return <button type="button" className="new-link day-press" onClick={() => toggle(line)}>{finishedWords(of)}</button>;
    const cells = x.cells[line];
    if (!cells.length || cells.every((c) => c.state === "nowork")) return NONE;
    if (cells.every((c) => c.state === "nopaper")) return <span className="day-nopaper">{x.key === "deliver" ? "No MTR row" : "No paper"}</span>;
    return <span className="new-wrap">{cells.map((c, i) => <Fragment key={c.word}>{i > 0 && ", "}{c.state === "nopaper" ? <span className="day-nopaper">none {c.word}</span> : c.state === "nowork" ? "–" : <button type="button" className="new-link day-press" aria-pressed={open === deptKey(x.key, line, c.word)} aria-label={`${x.label}, ${LINE_NAME[line]}${c.word && `, ${c.word}`}: ${c.share === null ? "its components" : `${c.share}%`}`} onClick={() => toggle(deptKey(x.key, line, c.word))}>{c.share === null ? "Made" : `${c.share}%`}{c.word && ` ${c.word}`}</button>}</Fragment>)}</span>;
  };
  return [
    { id: "dept", header: "Department", value: (x) => x.label, width: 170, ...plain, cell: (x) => <b>{x.label}</b> },
    ...page.lines.map((l): Column<DeptDayRow> => ({ id: l.line, header: LINE_NAME[l.line], value: (x) => shareWords(x, l.line), width: 150, ...plain, cell: (x) => share(x, l.line) })),
    { id: "held", header: "What held it", value: (x) => x.held || null, width: 480, ...plain, cell: (x) => <span className="new-wrap">{x.held || (d.day > d.newest ? "" : "–")}</span> },
  ];
}
