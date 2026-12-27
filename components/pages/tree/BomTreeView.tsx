"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Empty, Failed, Fold, Link, Loading, Notice, SearchInput } from "hadi-ui";
import { readPartsMap } from "@/app/orders/partsMapActions";
import { readBomTree } from "@/app/orders/treeActions";
import { componentName } from "@/lib/domain/componentName";
import { formatDayShort, formatFigure as f } from "@/lib/domain/format";
import type { ProductLine } from "@/lib/domain/lines";
import { rowHref, traceHref } from "@/lib/domain/links";
import type { MapChange } from "@/components/pages/setup/MapChange";
import type { PartsMapView } from "@/lib/server/partsMap";
import type { BomTree, TreeComponent, TreePaper, TreePart } from "@/lib/tracking/bomTree";
import { componentSays, faultSays, partSays, rootSays, shortName } from "@/lib/tracking/treeSays";
import { Branch, Branches, Leaf, LeafList, Leaves, Root, STAGE_WORD, Tree, type Tone } from "./draw";

const MapChangeDialog = dynamic(() => import("@/components/pages/setup/MapChange").then((m) => m.MapChangeDialog), { ssr: false });

/** More parts than this under a component stand in their map's own groups. */
const MANY = 40;
const toneOf = (c: TreeComponent): Tone => (!c.counted ? "rest" : c.left <= 0 && c.need > 0 ? "ok" : c.holdsMost ? "bad" : c.need > 0 && c.stages.length > 0 ? "mid" : "rest");
/** Something is known of how far a group's parts are. */
const told = (parts: readonly TreePart[]) => parts.some((p) => p.cells.length > 0) || parts.every((p) => p.done);
const partTone = (p: TreePart): Tone => (p.fault ? "mid" : p.short > 0 ? "bad" : p.done ? "ok" : !p.cells.length ? "rest" : p.at ? "mid" : "ok");

/** What the person is changing on the map from the tree, or asks to put back. */
type Ask = { change: MapChange; parts: string[]; /** It takes the last change back. */ back: boolean };
/** What takes a saved change back; an added line is found on the map again by what it is, never by being the newest. */
type Undo = { what: string; pick: (v: PartsMapView) => MapChange | null };

/** A BoM's tree, or one order's (#1398): what it is made of, how many of each part, how far each one is, and what looks
 *  wrong on its map with the press that mends it. The same one on the order's page, in the side panel and in Setup. */
export function BomTreeView({ line, mo, bom, day, canMap, stamp, onChanged }: { line: ProductLine; mo?: string; bom?: string; /** Read again when this moves: the page changed the map beside it. */ stamp?: number; /** The page's day; none = the newest. */ day?: string; canMap: boolean; onChanged?: () => void }) {
  const [got, setGot] = useState<{ key: string; tree: BomTree | null; error: string } | null>(null), [turn, setTurn] = useState(0), key = [line, mo, bom, day].join("|");
  useEffect(() => {
    let on = true;
    void readBomTree({ line, mo, bom, day }).catch(() => ({ ok: false as const, error: "Check your connection and try again." })).then((r) => { if (on) setGot({ key, tree: r.ok ? r.data : null, error: r.ok ? "" : r.error }); });
    return () => { on = false; };
  }, [line, mo, bom, day, key, turn, stamp]);
  if (!got || got.key !== key) return <Loading rows={8} />;
  if (!got.tree) return <Failed title="The tree did not open" onRetry={() => { setGot(null); setTurn((n) => n + 1); }}>{got.error}</Failed>;
  return <BomTreeDrawn key={key} tree={got.tree} canMap={canMap} onChanged={() => { setTurn((n) => n + 1); onChanged?.(); }} />;
}

export function BomTreeDrawn({ tree, canMap, onChanged }: { tree: BomTree; canMap: boolean; onChanged: () => void }) {
  const opens = tree.components.find((c) => c.holdsMost) ?? tree.components.find((c) => c.fault || c.parts.some((p) => p.fault)) ?? tree.components.find((c) => c.parts.length > 0);
  const [at, setAt] = useState<string | null>(opens?.key ?? null), [part, setPart] = useState<string | null>(null), [ask, setAsk] = useState<Ask | null>(null), [undo, setUndo] = useState<Undo | null>(null), [error, setError] = useState("");
  const map = tree.map, /** The map's lines when a change was opened, so that an added one is known. */ before = useRef<ReadonlySet<number>>(new Set());

  /** A change opens on the map as it stands now, never on what the tree was drawn from. */
  const change = useCallback(async (pick: (v: PartsMapView) => MapChange | null, back = false) => {
    setError("");
    const r = await readPartsMap({ line: tree.line, model: map ?? tree.bom }).catch(() => ({ ok: false as const, error: "Check your connection and try again." }));
    if (!r.ok) return setError(r.error);
    if (!back) before.current = new Set(r.data.rows.map((x) => x.id));
    const to = pick(r.data);
    if (to) setAsk({ change: to, parts: r.data.parts, back }); else setError("This line is not on the map any more. Refresh the page.");
  }, [tree.line, tree.bom, map]);
  const edit = (p: TreePart) => change((v) => { const row = v.rows.find((r) => r.id === p.lineId); return row ? { kind: "edit", row } : null; });
  const add = (component: string, partNo: number | null, name = "") => change(() => ({ kind: "add", initial: { component, partNo, name } }));
  const saved = (what: string, was: Ask) => {
    setAsk(null);
    // the lines there were when this change opened, kept with its undo: another change opened since reads its own
    const c = was.change, had = before.current;
    setUndo(was.back || c.kind === "void" || c.kind === "restore" ? null : { what, pick: c.kind === "edit" ? (v) => (v.rows.some((r) => r.id === c.row.id && !r.voided) ? c : null) : (v) => { const mine = v.rows.filter((r) => !r.voided && r.app && !had.has(r.id) && `${componentName(r.component)} #${r.partNo} is on ${v.model}` === what); return mine.length === 1 ? { kind: "void", row: mine[0], why: "Added by mistake" } : null; } });
    onChanged();
  };

  const says = rootSays(tree), many = tree.components.length;
  return (
    <>
      <Tree label={`What ${tree.name} is made of`}>
        <Root name={tree.bom || tree.name} sub={says.sub} value={tree.finished} of={tree.ordered} words={says.words} tone={says.tone}>
          {tree.madeBy.length > 0 && <span className="tree-made">{tree.madeBy.map((b) => <Link key={b} href={`${traceHref({ bom: b, line: tree.line })}&as=tree`}>{b}</Link>)}</span>}
        </Root>
        {many === 0 ? <Empty title="No component is known yet">Its parts map comes with the plan, or ask Claude to bring it in.</Empty> : (
          <Branches count={many}>
            {tree.components.map((c) => {
              const wrong = (c.fault ? 1 : 0) + c.parts.filter((p) => p.fault).length, lines = c.parts.filter((p) => p.lineId !== null).length;
              return (
                <Branch key={c.key} name={c.name} end={lines ? `${f(lines)} part${lines === 1 ? "" : "s"}` : undefined} tone={toneOf(c)} words={componentSays(c) || undefined}
                  steps={c.stages.map((s) => ({ name: STAGE_WORD[s.stage], n: Math.min(s.done, c.need), of: c.need, here: s.stage === c.holds && c.left > 0 }))}
                  mark={wrong > 0 && `${f(wrong)} to check on the map`} open={at === c.key} onOpen={() => { setAt(at === c.key ? null : c.key); setPart(null); }}>
                  <ComponentLeaves of={c} tree={tree} open={part} onOpen={(id) => setPart(id === part ? null : id)} canMap={canMap} onEdit={edit} onAdd={add} />
                </Branch>);
            })}
          </Branches>)}
      </Tree>
      {error && <Notice tone="danger">{error}</Notice>}
      {undo && <Notice tone="success"><b>{undo.what}.</b> <Button variant="quiet" onClick={() => void change(undo.pick, true)}>Undo</Button></Notice>}
      {ask && <MapChangeDialog line={tree.line} model={map ?? tree.bom} parts={ask.parts} change={ask.change} onClose={() => setAsk(null)} onSaved={(what) => saved(what, ask)} />}
    </>
  );
}

function ComponentLeaves({ of: c, tree, open, onOpen, canMap, onEdit, onAdd }: { of: TreeComponent; tree: BomTree; open: string | null; onOpen: (id: string) => void; canMap: boolean; onEdit: (p: TreePart) => void; onAdd: (component: string, partNo: number | null, name?: string) => void }) {
  const [q, setQ] = useState(""), [inGroup, setInGroup] = useState<string | null>(null), needle = q.trim().toLowerCase(), many = c.parts.length > MANY, on = c.parts.filter((p) => p.lineId !== null).length;
  const shown = c.parts.filter((p) => !needle || `${p.no ?? ""} ${p.name}`.toLowerCase().includes(needle));
  const loose = many && !needle ? shown.filter((p) => p.fault || p.short > 0 || !p.group) : shown, held = new Map<string, TreePart[]>();
  if (many && !needle) for (const p of shown) if (!loose.includes(p)) held.set(p.group!, [...(held.get(p.group!) ?? []), p]);
  const leaf = (p: TreePart) => {
    const says = partSays(p, tree.ordered > 0), at = p.cells.find((x) => x.stage === p.at) ?? p.cells.at(-1);
    return [
      <Leaf key={p.id} no={p.no} name={shortName(p.name) || "Not on the map"} title={p.name} per={p.per === null ? undefined : `${f(p.per)} a unit`} n={at?.done} of={at?.plan} says={says} tone={partTone(p)} loud={!!p.fault} open={open === p.id} onOpen={() => onOpen(p.id)} />,
      open === p.id && <li key={`${p.id}+`} className="tree-more">
        {p.fault && <p><b>{faultSays(p.fault, p.no)}</b></p>}
        {p.cells.length > 1 && <p>{p.cells.map((x) => `${STAGE_WORD[x.stage]} ${f(x.done)} of ${f(x.plan)}`).join(", ")}</p>}
        <Papers papers={p.papers} rows={p.paperRows} tree={tree} none={p.cells.length ? "No paper names it on its own yet." : `The papers write the whole ${c.name.toLowerCase()}, not this part.`} />
        {canMap && <div>{p.lineId !== null ? <Button onClick={() => onEdit(p)}>Correct this line</Button> : <Button variant="main" onClick={() => onAdd(c.component, p.no, p.name)}>Add it to the map</Button>}{p.fault?.kind === "offMap" && <span className="tree-quiet">A wrong number on the paper is corrected on its row: open the paper above.</span>}</div>}
      </li>,
    ];
  };
  return (
    <Leaves title={c.name} note={c.parts.length ? `${f(on)} part${on === 1 ? "" : "s"} in one ${c.name.toLowerCase()}. Press one for its papers and machines.` : undefined}
      end={<>{many && <SearchInput label={`Search the parts of the ${c.name.toLowerCase()}`} placeholder="Part or number" value={q} onChange={setQ} />}{canMap && c.parts.length > 0 && <Button variant="quiet" onClick={() => onAdd(c.component, null)}>Add a part</Button>}</>}>
      {c.fault && <Notice tone="warning"><b>{faultSays(c.fault, null)}</b> {canMap && <Button onClick={() => onAdd(c.component, null)}>Add its first part</Button>}</Notice>}
      {c.parts.length === 0 && !c.fault && <p className="tree-quiet">Its map lists no parts: it is counted as a whole.</p>}
      {loose.length > 0 && <LeafList>{loose.map(leaf)}</LeafList>}
      {held.size > 0 && <LeafList>{[...held].map(([group, parts]) => {
        const id = `group|${group}`, on = inGroup === group, left = parts.filter((p) => p.at).length;
        return [
          <Leaf key={id} no={parts.length} title={`${parts.length} part${parts.length === 1 ? "" : "s"}`} name={shortName(group)} tone={left ? "mid" : told(parts) ? "ok" : "rest"} says={!told(parts) ? undefined : left ? `${f(left)} with pieces left` : "All made"} open={on} onOpen={() => setInGroup(on ? null : group)} />,
          on && <li key={`${id}+`} className="tree-more"><LeafList>{parts.map(leaf)}</LeafList></li>,
        ];
      })}</LeafList>}
      {needle && shown.length === 0 && <p className="tree-quiet">No part of it has this name or number.</p>}
      {c.papers.length > 0 && <Fold title={`Papers that write the whole ${c.name.toLowerCase()} (${f(c.paperRows)})`}><Papers papers={c.papers} rows={c.paperRows} tree={tree} none="" /></Fold>}
    </Leaves>
  );
}

/** The days, machines and papers that made it; each opens its own thing beside the page. */
function Papers({ papers, rows, tree, none }: { papers: readonly TreePaper[]; rows: number; tree: BomTree; none: string }) {
  if (!papers.length) return none ? <p className="tree-quiet">{none}</p> : null;
  return (
    <>
      <ul className="tree-papers" data-look-list="">{papers.map((p, i) => (
        <li key={`${p.id}-${i}`}><Link href={rowHref(p)}>{formatDayShort(p.day)}, {p.shift.toLowerCase()}</Link><b>{f(p.pieces)} {p.stage.toLowerCase()}</b>{p.machine && <Link href={`/today?day=${p.day}&open=${encodeURIComponent(`m:${p.machine}`)}`}>{p.machine}</Link>}</li>))}
      </ul>
      {rows > papers.length && <p className="tree-quiet">The last {f(papers.length)} of {f(rows)}. <Link href={traceHref(tree.scope === "mo" ? { mo: tree.name, line: tree.line } : { bom: tree.bom, line: tree.line }) + "&show=papers"}>All its papers</Link></p>}
    </>
  );
}
