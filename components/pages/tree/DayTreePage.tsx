"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Beside, Empty, Failed, Fold, Link, Loading, SearchInput, SidePanel } from "hadi-ui";
import { Page } from "@/components/pages/kit";
import { QuietHead } from "@/components/pages/QuietHead";
import { readDayPaper, readDayTree } from "@/app/orders/treeActions";
import { downloadXlsx } from "@/components/downloadXlsx";
import { LineFilter, Strip } from "@/components/pages/strip/Strip";
import { DayTabs, RowsInside } from "@/components/pages/today/DayTabs";
import { usePrinting } from "@/components/pages/usePrinting";
import { useAddress } from "@/components/pages/useAddress";
import { formatDayShort, formatFigure as f } from "@/lib/domain/format";
import { LINE_NAME, lineParam } from "@/lib/domain/lines";
import { machineHref, recordsHref, rowHref, traceHref } from "@/lib/domain/links";
import { dayHref, type PageDay } from "@/lib/domain/pageDay";
import type { DayBom, DayComponent, DayPart, DayTree, DayWork } from "@/lib/tracking/dayTree";
import type { TreePaper } from "@/lib/tracking/bomTree";
import { dayBomSays, daySays, doneWord, lackSays, shortName } from "@/lib/tracking/treeSays";
import { Photo, photoBy, photoShort } from "@/components/pages/records/Photo";
import { WhoMade } from "./WhoMade";
import { RowsOrTree } from "./RowsOrTree";
import { Branch, Branches, Leaf, LeafList, Leaves, Root, Tree, type Tone } from "./draw";

const toneOf = (c: DayComponent): Tone => (c.went.outside > 0 || c.went.nothing > 0 ? "bad" : c.stages.every((s) => s.step || s.units > 0) ? "ok" : "mid");
const bomTone = (b: DayBom): Tone => (b.components.some((c) => toneOf(c) === "bad") ? "bad" : b.components.every((c) => toneOf(c) === "ok") ? "ok" : "mid");

/** What a day's papers came to (#1398): each BoM worked on, the parts made of it, the whole units they came to and what
 *  the next unit still waits for. Beside the rows themselves, one press away. */
export function DayTreePage({ d, floor }: { d: PageDay; floor: boolean }) {
  const { print } = usePrinting();
  const shift = d.shift === "full" ? undefined : d.shift, key = `${d.day}|${d.shift}`;
  const [got, setGot] = useState<{ key: string; tree: (DayTree & { look: number }) | null; error: string } | null>(null), [turn, setTurn] = useState(0);
  useEffect(() => {
    let on = true;
    void readDayTree({ day: d.day, shift }).catch(() => ({ ok: false as const, error: "Check your connection and try again." })).then((r) => { if (on) setGot({ key, tree: r.ok ? r.data : null, error: r.ok ? "" : r.error }); });
    return () => { on = false; };
  }, [d.day, shift, key, turn]);
  const [lineRaw, setLine] = useAddress("lineOf"), line = lineParam(lineRaw) ?? "", [q, find] = useAddress("q"), [, setAs] = useAddress("as"), [bom, setBom] = useAddress("bom"), needle = q.trim().toLowerCase();
  // a word in the address alone opens the table (a link to rows): searched here, the drawing says that it is the drawing
  const setQ = (v: string) => { if (v.trim()) setAs("bom"); find(v); };
  const tree = got?.key === key ? got.tree : null, counts = { look: tree?.look }, [paper, setPaper] = useState<DayWork | null>(null);
  const boms = useMemo(() => (tree?.boms ?? []).filter((b) => (!line || b.line === line) && (!needle || `${b.bom} ${b.components.map((c) => c.name).join(" ")}`.toLowerCase().includes(needle))), [tree, line, needle]);
  const at = boms.find((b) => b.key === bom) ?? boms[0];
  const excel = () => downloadXlsx(boms.flatMap((b) => b.components.flatMap((c) => (c.parts.length ? c.parts : [null]).map((p) => ({ Line: LINE_NAME[b.line], BoM: b.bom, Component: c.name, "Part #": p?.no ?? "", Part: p ? shortName(p.name) : "Whole component", Pieces: p?.pieces ?? c.pieces, Units: daySays(c), "Next unit": lackSays(c) })))), `By BoM ${d.day}`, "By BoM");
  const standard = (tree?.standard ?? []).filter((s) => (!line || s.line === line) && (!needle || s.name.toLowerCase().includes(needle))), extra = (tree?.extra ?? []).filter((x) => !line || x.line === line);
  const extraFoot = extra.length > 0 && <p><Link href={recordsHref({ day: d.day, kind: "extra", lineOf: line, shift: shift ?? "" })}>Work outside the plans: {f(extra.reduce((n, x) => n + x.pieces, 0))} pieces in {f(extra.reduce((n, x) => n + x.rows, 0))} rows</Link>, no part of a BoM here.</p>;
  const body = (): ReactNode => {
    if (got?.key !== key) return <Loading rows={10} />;
    if (!tree) return <Failed title="The day's tree did not open" onRetry={() => { setGot(null); setTurn((n) => n + 1); }}>{got.error}</Failed>;
    if (!at) return <Empty title={tree.boms.length ? "No BoM matches" : "Nothing is recorded on this day"}>{tree.boms.length ? "Another line or word has some." : "The papers show here once they are recorded."}{extraFoot}</Empty>;
    return (
      <div className="tree-day">
        <ul className="tree-picks" aria-label="The BoMs worked on">{boms.map((b) => (
          <li key={b.key} data-tone={bomTone(b)}><button type="button" aria-pressed={b.key === at.key} onClick={() => setBom(b.key)}><b>{b.bom}</b><span>{LINE_NAME[b.line]}, {dayBomSays(b)}</span></button></li>))}
        </ul>
        {extraFoot}
        <DayBomTree key={at.key} of={at} d={d} paper={paper} onPaper={setPaper} />
        {standard.length > 0 && <Fold title={`Made for no BoM (${f(standard.length)})`}><ul className="tree-papers">{standard.map((s) => <li key={`${s.line}${s.name}${s.stage}`}><b>{s.name}</b><span>{f(s.pieces)} {doneWord(s.stage)}</span><PaperLink of={s.papers[0]} /></li>)}</ul></Fold>}
      </div>
    );
  };
  return (
    <Beside name="day-tree" panel={paper?.recording ? <PaperBeside key={paper.recording} of={paper} day={d.day} onClose={() => setPaper(null)} /> : undefined}>
      <QuietHead>What did the day&apos;s papers come to?</QuietHead>
      <Strip label="Records" views={<DayTabs here="rows" records floor={floor} />} sub={<RowsInside here="rows" records floor={floor} counts={counts} />} line={<LineFilter value={line} onPick={setLine} />} shift={d.shift}
        on={(line ? 1 : 0) + (needle ? 1 : 0)} onClear={() => { setLine(""); setQ(""); }} find={{ label: "Search a BoM", placeholder: "BoM or component", value: q, onChange: setQ }} print={{ run: print, off: !boms.length }} excel={{ run: excel, off: !boms.length }} />
      <RowsOrTree tree day={d.day} />
      <Page>{body()}</Page>
    </Beside>
  );
}

const PaperLink = ({ of: p }: { of: TreePaper }) => <Link href={rowHref(p)}>{p.shift} paper</Link>;

/** The paper of what was pressed, beside the drawing, its row marked. */
function PaperBeside({ of: w, day, onClose }: { of: DayWork; day: string; onClose: () => void }) {
  const id = w.recording!, [got, setGot] = useState<Awaited<ReturnType<typeof readDayPaper>> | null>(null), set = got?.ok ? got.data.photos[id] : undefined;
  useEffect(() => { let on = true; void readDayPaper({ recording: id }).catch(() => ({ ok: false as const, error: "Check your connection and try again." })).then((r) => { if (on) setGot(r); }); return () => { on = false; }; }, [id]);
  return (
    <SidePanel panelKey={String(id)} title={photoShort(set?.files[0]?.name) || "The paper"} sub={set ? photoBy(set) : undefined} onClose={onClose} actions={<><Link href={rowHref({ day, id: w.id, recording: id })}>Its rows</Link>{w.machine && <Link href={machineHref(w.machine, day)}>{w.machine}, its day</Link>}</>}>
      {!got ? <Loading rows={6} /> : set ? <Photo recording={id} set={set} band={w.place ?? null} keepTurn={false} /> : <Empty title="The paper did not open">{got.ok ? "Nothing is kept of it." : got.error}</Empty>}
    </SidePanel>
  );
}

function DayBomTree({ of: b, d, paper, onPaper }: { of: DayBom; d: PageDay; paper: DayWork | null; onPaper: (w: DayWork) => void }) {
  const [at, setAt] = useState<string | null>((b.components.find((c) => toneOf(c) !== "ok") ?? b.components[0])?.key ?? null), [part, setPart] = useState<string | null>(null), done = b.ordered > 0 && b.finished >= b.ordered;
  return (
    <Tree label={`What the day made of ${b.bom}`}>
      <Root name={b.bom} sub={`${formatDayShort(d.day)}: ${dayBomSays(b)}`} value={b.finished} of={b.ordered} tone={bomTone(b)} words={b.ordered ? `${f(b.finished)} of ${f(b.ordered)} finished to date` : "No order of it is on the plan"}>
        <Link href={dayHref(`${traceHref({ bom: b.bom, line: b.line })}&as=tree`, d)}>{done ? "Its tree" : "Its whole tree, and what is left"}</Link>
      </Root>
      <Branches count={b.components.length}>{b.components.map((c) => (
        <Branch key={c.key} name={c.name} tone={toneOf(c)} words={lackSays(c) || undefined} steps={[]}
          face={<span className="tree-day-steps">{c.stages.map((s) => <StageLine key={s.stage} of={s} />)}</span>} mark={overSays(c.went)} open={at === c.key} onOpen={() => { setAt(at === c.key ? null : c.key); setPart(null); }}>
          <DayLeaves of={c} paper={paper} onPaper={onPaper} day={d.day} open={part} onOpen={(id) => setPart(id === part ? null : id)} />
        </Branch>))}
      </Branches>
    </Tree>
  );
}
/** Pieces of parts beside the whole units they came to; a paper that writes whole units says them once. */
function StageLine({ of: s }: { of: DayComponent["stages"][number] }) {
  if (s.step || s.pieces === s.units) return <span>{f(s.pieces)} {doneWord(s.stage)}{!s.step && <b>{unitsOf(s.units)}</b>}</span>;
  return <span>{f(s.pieces)} pcs {doneWord(s.stage)}<b data-none={s.units ? undefined : ""}>{s.units ? unitsOf(s.units) : "no whole unit"}</b></span>;
}
const unitsOf = (n: number) => `${f(n)} unit${n === 1 ? "" : "s"}`;
const overSays = (w: DayPart["went"]) => [w.outside > 0 && `${f(w.outside)} on no order`, w.nothing > 0 && `${f(w.nothing)} not counted`].filter(Boolean).join(", ") || undefined;

function DayLeaves({ of: c, day, open, onOpen, paper, onPaper }: { of: DayComponent; paper: DayWork | null; onPaper: (w: DayWork) => void; day: string; open: string | null; onOpen: (id: string) => void }) {
  const [q, setQ] = useState(""), needle = q.trim().toLowerCase(), parts = c.parts.filter((p) => !needle || `${p.no} ${p.name}`.toLowerCase().includes(needle));
  return (
    <Leaves title={c.name} note="Made on this day" end={c.parts.length > 24 && <SearchInput label={`Search the parts of the ${c.name.toLowerCase()}`} placeholder="Part or number" value={q} onChange={setQ} />}>
      <WhoMade of={c.stages} open={paper?.recording ?? null} onOpen={onPaper} />
      {c.parts.length === 0 ? <p className="tree-quiet">The papers write the whole {c.name.toLowerCase()}, not its parts.</p> : <LeafList>{parts.map((p) => [
        <Leaf key={p.id} no={p.no} name={shortName(p.name) || "Not on the map"} title={p.name} per={`${f(p.pieces)} pcs`} tone={p.went.outside > 0 || p.went.nothing > 0 ? "bad" : p.went.waiting > 0 ? "mid" : "ok"}
          says={[p.stages.map(doneWord).join(" and "), overSays(p.went) ?? (p.went.waiting > 0 && "waits for another part of its unit")].filter(Boolean).join(", ")} open={open === p.id} onOpen={() => onOpen(p.id)} />,
        open === p.id && <li key={`${p.id}+`} className="tree-more"><ul className="tree-papers" data-look-list="">{p.papers.map((x) => <li key={x.id}><PaperLink of={x} /><b>{f(x.pieces)} {doneWord(x.stage)}</b>{x.machine && <Link href={`/today?day=${x.day}&open=${encodeURIComponent(`m:${x.machine}`)}`}>{x.machine}</Link>}</li>)}</ul></li>,
      ])}</LeafList>}
      {c.went.outside > 0 && <p><Link href={`/today?view=outside&day=${day}&kind=beyond`}>Where could what is on no order go?</Link></p>}
      {c.lacks.length > 0 && <><h4>The next unit still waits for</h4><LeafList>{c.lacks.map((x) => <Leaf key={x.no} no={/^\d+$/.test(x.no) ? Number(x.no) : null} name={shortName(x.name) || x.no} per={`${f(x.short)} short`} n={x.done} of={x.plan} says={`${f(x.done)} of ${f(x.plan)} to date`} tone="bad" loud />)}</LeafList></>}
    </Leaves>
  );
}
