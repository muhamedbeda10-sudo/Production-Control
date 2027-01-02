"use client";

import dynamic from "next/dynamic";
import { useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button, DataTable, Empty, Figure, Figures, Link, Notice, Select, SidePanel, Status, useConfirm, type Column } from "hadi-ui";
import { DataPage } from "hadi-ui/templates";
import { tickNoProduction } from "@/app/records/noProductionActions";
import type { Change } from "@/components/logChange";
import { downloadXlsx } from "@/components/downloadXlsx";
import { NamedPart } from "@/components/pages/PartSign";
import { useAddress } from "@/components/pages/useAddress";
import { componentName } from "@/lib/domain/componentName";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { lineParam } from "@/lib/domain/lines";
import { partsMapHref, traceHref } from "@/lib/domain/links";
import { dayHref } from "@/lib/domain/pageDay";
import { MARK_LINE, noLineSaid, type MarkLine, deptLabel, missingCells, paperKey, paperOfKey } from "@/lib/domain/paperCells";
import { recordedPieces } from "@/lib/domain/rules/partNumbers";
import type { LogEntry } from "@/lib/tracking/recordingLog";
import { inSheets } from "@/lib/tracking/machineDays";
import { sumWent, WENT_LABEL, type Went } from "@/lib/tracking/rowPlaces";
import type { NoProductionOffer } from "@/lib/tracking/zeroPapers";
import { PhotoPanel } from "./PhotoPanel";
import { useViewHref } from "./RecordsViews";
import { DayTabs, RowsInside } from "@/components/pages/today/DayTabs";
import type { RowsViewProps } from "./RowsView";
import { isExtra, useRecords, whatOf } from "./useRecords";
import { RowKey } from "./useRowWork";
import { LineFilter, Strip } from "@/components/pages/strip/Strip";
import { useShown } from "@/components/pages/strip/useShown";

const FixBeside = dynamic(() => import("./ChangeForm").then((m) => m.FixBeside), { ssr: false });

const TONE: Record<Went, "success" | "warning" | "danger" | "info" | "neutral"> = { orders: "success", waiting: "warning", outside: "info", nothing: "danger", step: "neutral", already: "neutral" };
/** The rows counted in pieces: a row in sheets is never added to them. */
const inPieces = (rows: LogEntry[]) => rows.filter((e) => !(isExtra(e) && inSheets(e)));
const HOW: Record<Went, string> = {
  orders: "Pieces the app counted on an order.", waiting: "Counted on an order whose unit is short of another part: they become units once it is made.",
  outside: "Beyond what the orders need, and work on no plan.", nothing: "The app knows no order or part for them. Nothing recorded should stay here.", step: "A step on the way (stud, blasting): its part is counted when the stage is done.",
  already: "Transformer bending is counted by its cutting paper, and a paper older than a count on the floor is inside that count: neither is added again.",
};
export type NoProduction = Partial<Record<"Day" | "Night", (NoProductionOffer & { can: boolean })[]>>;

/** Records, Papers (#1287, R021): the papers of the day, a department and shift each, and where the pieces of the one
 *  picked went: no piece is lost between the paper and the orders. */
export function PapersView({ d, feed, canFix, floor, noProduction }: Omit<RowsViewProps, "view" | "mapLines"> & { noProduction: NoProduction }) {
  const r = useRecords(feed, d), href = useViewHref(), router = useRouter();
  const [lineRaw, setLine] = useAddress("lineOf"), line = lineParam(lineRaw) ?? "", [cell, setCell] = useAddress("cell"), [paper, setPaper] = useAddress("paper"), photo = Number(paper) || null;
  const [at, setAt] = useState<number | null>(null), [fixing, setFixing] = useState<Extract<Change, { kind: "fix" }> | null>(null), typing = useRef(false), [confirm, dialog] = useConfirm();
  const live = r.rows.filter((e) => !e.voided && (!line || e.line === line)), shifts = (["Day", "Night"] as const).filter((s) => d.shift === "full" || d.shift === s.toLowerCase());
  const ofKey = (k: string) => { const p = paperOfKey(k); return p ? live.filter((e) => e.dept === p.dept && e.shift === p.shift) : []; };
  // the papers of the grid, then any other department that wrote rows
  const listed = feed.grid.filter((g) => !line || (g.shop === "TR") === (line === "TR")).flatMap((g) => g.rows.flatMap((x) => shifts.map((s) => ({ key: paperKey(x.dept, s), label: `${x.label} ${g.shop === "TR" ? "TR" : "LV/MB"}, ${s.toLowerCase()}`, ...x[s === "Day" ? "day" : "night"] }))));
  const other = [...new Set(live.filter((e) => e.dept).map((e) => paperKey(e.dept!, e.shift)))].filter((k) => !listed.some((x) => x.key === k)).map((key) => ({ key, label: `${deptLabel(paperOfKey(key)!.dept)}, ${paperOfKey(key)!.shift.toLowerCase()}`, due: 0, got: 0, rows: 1, word: "" as const }));
  const papers = [...listed, ...other].map((x) => ({ ...x, went: sumWent(inPieces(ofKey(x.key))), n: ofKey(x.key).length, asks: ofKey(x.key).filter(r.needsLook).length })).filter((x) => x.due > 0 || x.n > 0 || x.word);
  // the paper with pieces on nothing opens first, then the one with the most waiting
  const opening = [...papers].sort((a, b) => b.went.nothing - a.went.nothing || b.went.waiting - a.went.waiting)[0]?.key ?? "";
  const key = papers.some((x) => x.key === cell) || missingCells(feed.grid, d.shift).some((m) => m.key === cell) ? cell : opening, now = papers.find((x) => x.key === key), picked = paperOfKey(key), rows = ofKey(key);
  const went = sumWent(inPieces(rows)), total = went.orders + went.waiting + went.outside + went.nothing + went.step + went.already;
  const photosHere = [...new Set(rows.map((e) => e.recording).filter((x): x is number => x !== null))], current = rows.find((e) => e.id === at);
  const next = papers[(papers.findIndex((x) => x.key === key) + 1) % Math.max(1, papers.length)];
  /** Another row, photo or paper asks first when a fix is typed and not saved. */
  const leave = async (then: () => void) => {
    if (typing.current && !(await confirm({ title: "Leave the fix typed here?", body: "It is not saved.", confirm: "Leave it", danger: true }))) return;
    setFixing(null); then();
  };
  const show = (e: LogEntry) => { setAt(e.id); setPaper(e.recording === null ? "" : String(e.recording)); };
  const open = (e: LogEntry) => void leave(() => show(e)), turnTo = (k: string) => void leave(() => { setCell(k); setAt(null); setPaper(""); });
  const words = (e: LogEntry): ReactNode => {
    const to = e.placedMo || e.mo, order = to && <Link href={dayHref(traceHref({ mo: to, line: e.line }), d)}>{e.bom || e.fg || to}{(e.bom || e.fg) && <span className="hd-muted"> {to}</span>}</Link>;
    if (isExtra(e)) return `${e.extra === "Other" ? "Other work" : e.extra}, on no order`;
    if (e.went?.at === "orders") return <>Order {order}</>;
    if (e.went?.at === "waiting") return order ? <>Order {order}: {(feed.waits[e.id] ?? "Waits for another part").replace(/^W/, "w")}</> : "Waits for another part of its unit; no open order needs it yet";
    if (e.went?.at === "outside") return <>{formatFigure(e.went.outside)} more than the orders need{e.went.orders > 0 && <>, {formatFigure(e.went.orders)} on order {order}</>}</>;
    if (e.went?.at === "already") return e.placed.startsWith("in the count of") ? `Inside the floor count${e.placed.replace(/^in the count/, "").replace(/ · .*/, "")}` : e.placed ? "Counted by its cutting paper" : "Compared only: its project counts by its cutting programs";
    if (e.went?.at === "step") return "Counted when its stage is done";
    return <span className="new-answers"><span>{e.review?.[0] ?? "No order or part is known for it"}</span>{canFix && <Button onClick={() => void leave(() => { show(e); setFixing({ kind: "fix", row: e }); })}>Say what it is</Button>}{e.bom && <Link href={partsMapHref(e.line, e.bom)}>Its parts map</Link>}</span>;
  };
  const longest = Math.max(1, ...rows.map((e) => (isExtra(e) && inSheets(e) ? 0 : (isExtra(e) ? e.qty : recordedPieces(e) ?? e.qty) ?? 0)));
  const columns: Column<LogEntry>[] = [
    { id: "part", header: "Part", value: (e) => componentName(e.part) || "No part name", width: 215, pinned: true, cell: (e) => <NamedPart part={e.part}><b>{componentName(e.part) || "No part name"}</b><RowKey id={e.id} />{(e.partsName || e.partsNo) && <span className="hd-muted">{e.partsName || e.partsNo}</span>}</NamedPart> },
    { id: "bom", header: "BoM", value: (e) => e.bom || e.fg || null, width: 140, hidden: photo !== null },
    { id: "machine", header: "Machine", value: (e) => e.machine || null, width: 95, hidden: photo !== null },
    { id: "pieces", header: "Pieces", value: (e) => (isExtra(e) ? e.qty : recordedPieces(e) ?? e.qty), kind: "number", width: 140, cell: (e) => { const n = isExtra(e) ? e.qty : recordedPieces(e) ?? e.qty; return isExtra(e) && inSheets(e) ? `${formatFigure(n ?? 0)} sheets` : n === null ? null : <span className="long-bar" data-tone={e.went ? TONE[e.went.at] : "neutral"}><i aria-hidden style={{ inlineSize: `${Math.max(3, (n / longest) * 72)}px` }} /><b>{formatFigure(n)}</b></span>; } },
    { id: "went", header: "Where they went", value: (e) => (e.went ? WENT_LABEL[e.went.at] : null), width: 180, cell: (e) => e.went && <Status tone={TONE[e.went.at]}>{WENT_LABEL[e.went.at]}</Status> },
    { id: "words", header: "In words", value: (e) => feed.waits[e.id] ?? e.placed ?? null, width: 300, cell: (e) => <span className="new-wrap">{words(e)}</span> },
  ];
  const { onShown, shown } = useShown(rows, (e) => String(e.id)), excel = (shown: LogEntry[]) => downloadXlsx(shown.map((e) => ({ Part: componentName(e.part), "Parts #": e.partsNo, BoM: e.bom || e.fg, Machine: e.machine, Pieces: isExtra(e) ? e.qty : recordedPieces(e) ?? e.qty, "Where they went": e.went ? WENT_LABEL[e.went.at] : "", Order: e.placedMo, "In words": feed.waits[e.id] ?? e.placed })), `Paper ${now?.label} ${feed.to}`, "Paper");
  const set = photo === null ? undefined : r.photos[photo], quiet = (noProduction[picked?.shift as "Day" | "Night"] ?? []).filter((x) => x.dept.trim().toLowerCase() === picked?.dept.trim().toLowerCase() && (!line || !x.line || x.line === line) && (x.ticked || rows.length === 0 || rows.some((e) => !isExtra(e))));
  return (<>{dialog}
    <DataPage
      title="Papers of the day"
      strip={<>
        <Strip label="Papers" views={<DayTabs here="papers" records floor={floor} />} sub={<RowsInside here="papers" records floor={floor} counts={{ look: r.rows.filter(r.needsLook).length }} />} line={<LineFilter value={line} onPick={setLine} />} shift={d.shift}
          filters={papers.length > 1 && <span className="new-narrow"><Select aria-label="Paper" value={key} onChange={(e) => turnTo(e.target.value)} options={papers.map((x) => ({ value: x.key, label: x.label }))} /></span>}
          on={line ? 1 : 0} onClear={() => setLine("")} excel={{ run: () => excel(shown()), off: !rows.length }} />
        {r.error && <div className="new-says"><Notice tone="danger">{r.error}</Notice></div>}
      </>}
      table={<div className="new-look">
        <nav className="new-groups" aria-label="Papers of the day">
          {papers.map((x) => (
            <button key={x.key} type="button" aria-current={x.key === key || undefined} onClick={() => turnTo(x.key)}>
              <span>{x.label}</span>{x.word ? <span className="hd-muted">{x.word}</span> : x.got < x.due ? <Status tone="danger">{x.due > 1 ? `${formatFigure(x.got)} of ${formatFigure(x.due)}` : "Missing"}</Status> : x.went.nothing > 0 ? <Status tone="danger">{formatFigure(x.went.nothing)} on nothing</Status> : <span>{formatFigure(x.went.orders + x.went.waiting + x.went.outside + x.went.nothing + x.went.step + x.went.already)}</span>}
            </button>
          ))}
        </nav>
        <div className="new-paper">
          {!papers.length ? <Empty title="No paper is expected on this day">It is a day off, or nothing is recorded yet.</Empty> : <>
            <header><h2>{now?.label ?? deptLabel(picked?.dept ?? "")}, {formatDayShort(feed.to)}{rows.length > 0 && `: where its ${formatFigure(total)} pieces went`}</h2>{!!now?.asks && <Link href={href("look", { paper: "" })}>{formatFigure(now.asks)} to look at</Link>}{photosHere.length > 0 && <Button aria-pressed={photo !== null} onClick={() => void leave(() => setPaper(photo === null ? String(photosHere[0]) : ""))}>{photo === null ? "Show its photo" : "Hide the photo"}</Button>}{next && next.key !== key && <Button variant="main" onClick={() => turnTo(next.key)}>Next paper</Button>}</header>
            {rows.length > 0 && <Figures label="Where its pieces went">
              {(["orders", "waiting", "outside", "nothing", ...(["step", "already"] as const).filter((k) => went[k] > 0)] as const).map((k) => <Figure key={k} value={formatFigure(went[k])} label={WENT_LABEL[k].toLowerCase()} tone={k === "nothing" && went[k] > 0 ? "danger" : undefined} note={k === "nothing" ? "should be 0" : undefined} how={{ counts: HOW[k], rule: "Pieces as the papers write them, each row where the app counted it. The parts add up to the paper.", source: "Recorded papers" }} />)}
            </Figures>}
            <NoProductionTick key={`tick ${key}`} rows={quiet} day={feed.to} shift={picked!.shift as "Day" | "Night"} onSaved={() => router.refresh()} />
            {rows.length > 0 ? <DataTable key={key} onShown={onShown} fill full phone="cards" name="records-papers" label={`Rows of ${now?.label}`} noun={{ one: "row", other: "rows" }} columns={columns} rows={rows} rowKey={(e) => String(e.id)} openKey={at === null ? null : String(at)} onOpen={open}
              rowTone={(e) => (e.went?.at === "nothing" ? "danger" : undefined)} />
              : <Empty title={now?.word || "No paper of it yet"} action={floor ? <Link href={href("attendance", { type: picked?.shift.toLowerCase() ?? "" })}>Type its attendance</Link> : undefined}>{now?.word ? "Nothing is expected from it." : "Send its photo to be recorded, type its rows in All rows, or say it made nothing."}</Empty>}
          </>}
        </div>
      </div>}
      panel={set && photo !== null ? <PhotoPanel id={photo} set={set} band={current?.recording === photo ? current.place ?? null : null} order={photosHere} reviewed={r.reviewed} canFix={canFix} onMark={r.mark} more={feed.tabs.byPaper[photo]} onOpen={(id) => void leave(() => { setAt(null); setPaper(String(id)); })} onClose={() => void leave(() => setPaper(""))}
        above={fixing ? <FixBeside key={fixing.row.id} change={fixing} typed={typing} reviewed={fixing.row.recording !== null ? r.reviewed[fixing.row.recording] : undefined} onClose={() => setFixing(null)} onDone={(c) => { setFixing(null); void r.afterChange(c); }} />
          : current ? <section className="new-asked"><b>{whatOf(current)}</b>{current.voided && <Status tone="unknown">Voided</Status>}<p>{words(current)}</p></section> : undefined} />
        : fixing ? <SidePanel panelKey={`f${fixing.row.id}`} title="Fix the row" sub="Typed, no photo" onClose={() => void leave(() => undefined)}><FixBeside key={fixing.row.id} change={fixing} typed={typing} onClose={() => setFixing(null)} onDone={(c) => { setFixing(null); void r.afterChange(c); }} /></SidePanel> : undefined}
    />
  </>);
}

/** A department that made nothing on a shift hands in no paper: said here, its paper is missing no more (#269). Taking
 *  the word back voids it, never deletes it. */
export function NoProductionTick({ rows, day, shift, onSaved }: { /** Of one department. */ rows: (NoProductionOffer & { can: boolean })[]; day: string; shift: "Day" | "Night"; onSaved: () => void }) {
  const [busy, start] = useTransition(), [asked, setAsked] = useState<MarkLine>(""), [error, setError] = useState("");
  const tick = (row: NoProductionOffer) => { setAsked(row.line); start(async () => {
    const r = await tickNoProduction({ date: day, shift, dept: row.dept, line: row.line, on: !row.ticked }).catch(() => ({ ok: false as const, error: "Not saved: check your connection and try again." }));
    setError(r.ok ? "" : r.error);
    if (r.ok) onSaved();
  }); };
  if (error) return <Notice tone="danger">{error}</Notice>;
  const said = rows.filter((r) => r.ticked), open = rows.filter((r) => !r.ticked), one = open.length === 1 ? open[0] : undefined, noLine = open[0]?.noLine ?? 0;
  const button = (r: (typeof rows)[number], words: string) => r.can && <Button key={r.line} busy={busy && asked === r.line} disabled={busy} onClick={() => tick(r)}>{words}</Button>;
  return <>
    {said.map((r) => <Notice key={r.line} tone="neutral" action={button(r, "Take it back") || undefined}>{r.line && <b>{MARK_LINE[r.line]}: </b>}Said to have made nothing on this shift: no paper is expected.</Notice>)}
    {open.length > 0 && <Notice tone="warning" action={open[0].can ? <span className="new-answers">{open.map((r) => button(r, one || !r.line ? "It made nothing" : MARK_LINE[r.line]))}</span> : undefined}>
      {one?.line && <b>{MARK_LINE[one.line]}: </b>}No production is recorded on this shift.{noLine > 0 && ` ${noLineSaid(noLine)}.`}</Notice>}
  </>;
}
