"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Ban, Box, ChevronDown, ChevronRight, FileText, History, ListTree, Pencil, Plus, Scissors, X } from "lucide-react";
import { Badge } from "@/components/Badge";
import { PARTS_STATE_LOOK, PartsStateBadge } from "@/components/PartsStateBadge";
import { Button, EmptyState, IconButton, Kpi, KpiStrip, Segmented } from "@/components/primitives";
import { ErrorState, TableFrame } from "@/components/DataTable";
import { Drawer } from "@/components/Modal";
import { FilterSelect, SearchBox } from "@/components/FilterControls";
import { HistoryModal } from "@/components/HistoryModal";
import { MapChangeModal, type MapChange } from "@/components/report/PartsMaps";
import { bomMapAction } from "@/app/trace/bomMapActions";
import { readPartsMap } from "@/app/tracker/partsMapActions";
import { formatDate, formatQty } from "@/lib/domain/format";
import { traceHref, partsMapHref } from "@/lib/domain/links";
import type { ProductLine } from "@/lib/domain/lines";
import { shortWords, type StageWait } from "@/lib/domain/rules/stageWaits";
import type { BomMap, MapComponent, MapLine, MapPart, MapState } from "@/lib/tracking/bomMap";
import type { Part3d } from "@/lib/tracking/box3d";
import { boxModelOf, drawsTransformer } from "@/lib/domain/boxModel";
import type { LinkedPart } from "@/lib/tracking/partsMap";
import type { PartsMapView } from "@/lib/server/partsMap";

/** An engine stage's short word where space is tight (the map's stage chips): Cutting -> Cut … Delivery ->
 *  Dlvd; a stage without one (a meter box's welding steps) as it is. */
function engineStageShort(stage: string): string {
  return ({ cutting: "Cut", "shot blasting": "SHB", bending: "Bend", welding: "Weld", painting: "Paint", delivery: "Dlvd", punching: "Punch" } as Record<string, string>)[stage.trim().toLowerCase()] ?? stage;
}

// Trace's Map tab (#536, ADR 0065): a BoM (or one of its MOs) drawn left to right — the BoM and its MOs, each component
// with its stage pipeline and what it waits on, each Parts # at every stage, the library's cut parts it is cut from —
// each node coloured by its state. A part opens a drawer: its figures per stage, its papers, its parts map line, and the
// fixes (edit, void, add a part: the parts maps' own change, reviewed then confirmed, kept in Change history). Every
// figure is the server's (lib/tracking/bomMap.ts); this only draws them.

export type MapOf = { bom: string } | { mo: string };

// the 3D box (#734) or transformer (#742) and three.js load only when its view opens
const Box3dPanel = dynamic(() => import("./Box3dView").then((m) => m.Box3dPanel), {
  ssr: false,
  loading: () => <div className="h-[75dvh] min-h-[24rem] lg:h-[calc(100dvh-6rem)] rounded-card border border-border/60 bg-surface-2/60 animate-pulse" role="status" aria-label="Drawing it in 3D" />,
});
type Show = "all" | "left" | "missing";

const stateClass = (s: MapState) => `bt-${s}`;
const partWords = (p: { no: number | null; name: string }) => `${p.no !== null ? `#${p.no} ` : ""}${p.name || "—"}`;


/** A stage's wait in a few words (lib/domain/rules/stageWaits.ts). */
function waitWords(w: StageWait): string {
  if (w.kind === "done") return "";
  if (w.kind === "ready") return `${formatQty(w.units)} ready from ${w.from}`;
  const parts = shortWords(w.parts, formatQty);
  return `Waits on ${w.on}${parts ? `: ${parts}` : ""}`;
}

/** What the person picked on the map: a part, a component, a library cut part no line takes. */
type Picked = { kind: "part"; component: string; part: MapPart } | { kind: "component"; component: MapComponent } | { kind: "cut"; component: string; cut: LinkedPart };
const pickedTitle = (p: Picked) => (p.kind === "component" ? p.component.component : p.kind === "part" ? partWords(p.part) : p.cut.name);
/** A new map line's first fields, as the map knows them. */
type AddInitial = { partNo?: number | null; name?: string; libNames?: string[]; pcs?: number };
type Fixes = { onFix: (kind: "edit" | "void", l: MapLine) => void; onAdd: (component: string, initial?: AddInitial) => void; onHistory: (l: MapLine) => void };

export function BomMapPanel({ line, of, canEdit }: { line: ProductLine; of: MapOf; canEdit: boolean }) {
  const router = useRouter();
  const [data, setData] = useState<BomMap | { error: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [show, setShow] = useState<Show>("all");
  const [q, setQ] = useState("");
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [cutOpen, setCutOpen] = useState<ReadonlySet<string>>(new Set());
  const [picked, setPicked] = useState<Picked | null>(null);
  const [edit, setEdit] = useState<{ view: PartsMapView; change: MapChange } | null>(null);
  const [historyOf, setHistoryOf] = useState<MapLine | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [view, setView] = useState<"tree" | "3d">("3d");
  const bom = "bom" in of ? of.bom : "", mo = "mo" in of ? of.mo : "";

  useEffect(() => {
    let live = true;
    bomMapAction({ line, bom, mo })
      .then((r) => { if (live) setData(r.ok ? r.data : { error: r.error }); })
      .catch(() => { if (live) setData({ error: "The map could not be read: try again." }); });
    return () => { live = false; };
  }, [line, bom, mo, attempt]);

  /** Open a fix of the parts map: its lines are read first (the change's own form needs the line as it is now). */
  const fix = async (model: string | null, change: (view: PartsMapView) => MapChange | null) => {
    setNote(null);
    if (!model) { setNote({ ok: false, text: "This BoM has no parts map to change: add its first line from Setup › Planning library › Parts maps." }); return; }
    const r = await readPartsMap({ line, model }).catch(() => ({ ok: false as const, error: "The parts map could not be read: try again." }));
    if (!r.ok) { setNote({ ok: false, text: r.error }); return; }
    const c = change(r.data);
    if (!c) { setNote({ ok: false, text: "This line is no longer on the map: the map is read again." }); setAttempt((a) => a + 1); return; }
    setEdit({ view: r.data, change: c });
  };
  const saved = (what: string) => { setEdit(null); setPicked(null); setNote({ ok: true, text: what }); setData(null); setAttempt((a) => a + 1); router.refresh(); };

  const words = q.trim().toLowerCase();
  // the components as the filter shows them (Show and the search), worked out once per change of either
  const shown = useMemo(() => {
    if (!data || "error" in data) return [];
    const keep = (p: MapPart) => (show === "all" || (show === "left" ? p.state !== "done" : p.state === "missing"))
      && (!words || partWords(p).toLowerCase().includes(words) || p.line?.cut.some((c) => c.name.toLowerCase().includes(words)));
    return data.components.map((c) => ({
      c,
      parts: [
        ...c.parts.filter(keep).map((p) => ({ p, gap: undefined as string | undefined })),
        ...(show === "all" ? c.unrecorded.filter(keep) : []).map((p) => ({ p, gap: p.state === "done" ? "Done with the component" : "Not recorded by Parts # yet" })),
      ],
      untaken: show === "all" && !words ? c.untaken : [],
    }));
  }, [data, show, words]);

  if (data === null) return <p className="text-muted" role="status">Drawing the map…</p>;
  if ("error" in data) return <ErrorState title="The map could not be drawn" detail={data.error} onRetry={() => { setData(null); setAttempt((a) => a + 1); }} />;

  const toggle = (set: ReadonlySet<string>, k: string) => { const n = new Set(set); if (n.has(k)) n.delete(k); else n.add(k); return n; };
  const allClosed = data.components.every((c) => closed.has(c.component));
  // a meter box BoM is drawn in 3D too: its part opens the map's own drawer
  // a meter box is drawn from its drawings, a transformer from its BoM's cut parts (built in the 3D view's chunk)
  const box = boxModelOf(data.boxKind, data.boxVersion);
  const tr = !box && drawsTransformer(data);
  const in3d = (box !== null || tr) && view === "3d";
  const open3d = (p: Part3d) => {
    if (p.component && p.mapPart) setPicked({ kind: "part", component: p.component.component, part: p.mapPart });
    else if (p.component) setPicked({ kind: "component", component: p.component });
  };

  return (
    <section className="flex flex-col gap-3" aria-label={`Map of ${data.mo ?? data.bom}`}>
      {(box || tr) && <Segmented label="Map view" value={view} onChange={setView} options={[{ value: "3d", label: tr ? "3D transformer" : "3D box", icon: <Box size={14} aria-hidden /> }, { value: "tree", label: "Tree", icon: <ListTree size={14} aria-hidden /> }]} />}
      {in3d ? <Box3dPanel map={data} model={box} onOpen={open3d} /> : <>
      <div className="flex flex-wrap items-center gap-2">
        <FilterSelect label="Show" value={show} onChange={(v) => setShow(v as Show)} required options={[{ value: "all", label: "Every part" }, { value: "left", label: "What is left" }, { value: "missing", label: "Missing" }]} />
        <SearchBox value={q} onChange={setQ} placeholder="Find a part # or name…" settle />
        <Button size="sm" variant="ghost" icon={allClosed ? ChevronDown : ChevronRight} onClick={() => setClosed(allClosed ? new Set() : new Set(data.components.map((c) => c.component)))}>{allClosed ? "Open all" : "Fold all"}</Button>
        <span className="ms-auto flex flex-wrap items-center gap-1 text-fine text-muted" aria-label="Colours">
          {(["done", "started", "missing", "idle"] as const).map((s) => <PartsStateBadge key={s} state={s} />)}
        </span>
      </div>
      {note && <p role={note.ok ? "status" : "alert"} className={`rounded-ctl px-3 py-2 text-sm font-semibold ${note.ok ? "bg-ok-bg text-ok-fg" : "bg-bad-bg text-bad-fg"}`}>{note.text}</p>}
      {!data.hasMap && (
        <p className="rounded-ctl bg-warn-bg px-3 py-2 text-sm text-warn-fg">
          {data.bom} has no parts map: its Parts # papers make no units until it has one.{" "}
          <Link className="font-semibold underline" href={partsMapHref(line, data.bom)}>Add it on Parts maps</Link>
        </p>
      )}

      <div className="bom-tree">
        <ul aria-label={`${data.bom}: components and parts`}>
          <li>
            <RootNode map={data} line={line} />
            {data.components.length > 0 && (
              <ul>
                {shown.map(({ c, parts, untaken }) => {
                  const open = !closed.has(c.component);
                  return (
                    <li key={c.component}>
                      <ComponentNode c={c} open={open} onToggle={() => setClosed((s) => toggle(s, c.component))} onOpen={() => setPicked({ kind: "component", component: c })} hidden={c.parts.length + c.unrecorded.length - parts.length} />
                      {open && (parts.length + untaken.length > 0 || canEdit) && (
                        <ul aria-label={`${c.component}: its parts`}>
                          {parts.map(({ p, gap }) => (
                            <li key={p.id}>
                              <PartNode p={p} gap={gap} sel={picked?.kind === "part" && picked.part.id === p.id} onOpen={() => setPicked({ kind: "part", component: c.component, part: p })} cutOpen={cutOpen.has(p.id)} onCut={() => setCutOpen((s) => toggle(s, p.id))} />
                              {cutOpen.has(p.id) && !!p.line?.cut.length && <CutLeaves cut={p.line.cut} />}
                            </li>
                          ))}
                          {untaken.map((cut) => (
                            <li key={`cut|${cut.name}|${cut.size}`}>
                              <button type="button" className="bt-node bt-leaf bt-gap bt-idle" onClick={() => setPicked({ kind: "cut", component: c.component, cut })} title="A cut part of the library no line of the parts map takes: its papers are never counted">
                                <span className="flex items-center gap-1"><Scissors size={12} aria-hidden /><b>{cut.name}</b></span>
                                <span className="text-muted">{cutWords(cut)} · not on the parts map</span>
                              </button>
                            </li>
                          ))}
                          {canEdit && (
                            <li>
                              <Button size="sm" variant="ghost" icon={Plus} className="bt-more" onClick={() => fix(data.model, () => ({ kind: "add", initial: { component: c.component } }))}>Add a part to {c.component}</Button>
                            </li>
                          )}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </li>
        </ul>
        {!data.components.length && <EmptyState compact icon={ListTree} title="No components on the plan" hint="Only an MO of this line's plans has components to draw." />}
      </div>
      </>}

      {picked && (
        <Drawer label={pickedTitle(picked)} onClose={() => setPicked(null)} className="no-print" panelClassName="right-0 w-full sm:w-[34rem] animate-[drawerin_0.2s_ease-out]">
          <DrawerBody picked={picked} map={data} line={line} canEdit={canEdit} onClose={() => setPicked(null)}
            onFix={(kind, l) => fix(l.model, (v) => { const row = v.rows.find((r) => r.id === l.id && !r.voided); return row ? { kind, row } : null; })}
            onAdd={(component, initial) => fix(data.model, () => ({ kind: "add", initial: { component, ...initial } }))}
            onHistory={setHistoryOf} />
        </Drawer>
      )}
      {edit && <MapChangeModal line={line} model={edit.view.model ?? data.model ?? ""} parts={edit.view.parts} library={edit.view.library?.parts ?? null} change={edit.change} onClose={() => setEdit(null)} onSaved={saved} />}
      {historyOf && <HistoryModal title={`${historyOf.model} · ${historyOf.component} ${partWords({ no: historyOf.partNo, name: historyOf.name })}`} query={`table=TrackRow&id=${historyOf.id}`} onClose={() => setHistoryOf(null)} />}
    </section>
  );
}

const cutWords = (c: LinkedPart) => [c.size, c.thk !== null ? `${formatQty(c.thk)} mm` : "", c.material, c.qty !== 1 ? `×${formatQty(c.qty)}` : ""].filter(Boolean).join(" · ");

/** The root: the BoM (or the MO), its figures and its MOs, each opening its own trace. */
function RootNode({ map, line }: { map: BomMap; line: ProductLine }) {
  return (
    <div className={`bt-node bt-wide ${stateClass(map.state)}`}>
      <div className="flex items-center justify-between gap-2">
        <b className="ltr">{map.mo ?? map.bom}</b>
        <PartsStateBadge state={map.state} />
      </div>
      {map.mo && <div className="text-fine text-muted">BoM <Link className="text-brand-ink font-semibold hover:underline ltr" href={traceHref({ bom: map.bom, line })}>{map.bom}</Link></div>}
      <div className="mt-1 grid grid-cols-3 gap-1 text-center text-fine">
        <span><b className="block text-md tabnum">{formatQty(map.complete)}<span className="text-muted font-normal">/{formatQty(map.plan)}</span></b>complete</span>
        <span className={map.missing ? "text-bad-fg" : ""}><b className="block text-md tabnum">{formatQty(map.missing)}</b>missing</span>
        <span className={map.delayed ? "text-bad-fg" : ""}><b className="block text-md tabnum">{formatQty(map.delayed)}</b>delayed</span>
      </div>
      <ul className="mt-1 flex flex-col gap-1 text-fine" aria-label="Its MOs">
        {[...map.mos].sort((a, b) => Number(b.open) - Number(a.open)).map((m) => (
          <li key={m.mo} className="border-t border-border/60 pt-1">
            <span className="flex items-center gap-1.5">
              <Link className="text-brand-ink font-semibold hover:underline ltr" href={traceHref({ mo: m.mo, line })} title={`Trace ${m.mo}`}>{m.mo}</Link>
              <span className="tabnum">{formatQty(Math.min(m.complete, m.qty))}/{formatQty(m.qty)}</span>
              <span className="ms-auto">{m.status === "Delayed" ? <Badge tone="danger" title={m.delayReason || undefined}>Delayed</Badge> : !m.open ? <Badge tone="neutral">Closed</Badge> : null}</span>
            </span>
            {(m.due || m.week.length > 0) && (
              <span className="block text-muted" title={m.week.map((d) => `${d.label}: ${d.items.join(", ")} ${formatQty(d.req)}`).join("\n") || undefined}>
                {m.due && `due ${formatDate(m.due)}`}{m.due && m.week.length > 0 && " · "}{m.week.length > 0 && `week: ${m.week.map((d) => d.label.split(" ")[0]).join(", ")}`}
              </span>
            )}
          </li>
        ))}
      </ul>
      {map.countedTo && <div className="mt-1 text-label text-muted">papers to {formatDate(map.countedTo)}</div>}
    </div>
  );
}

/** A stage as a chip: its short word, done of plan (or of pieces needed), coloured by its state. */
function StageChip({ stage, state, done, of, title }: { stage: string; state: MapState; done: number; of: number; title: string }) {
  return <span className={`bt-stage ${stateClass(state)}`} title={title}>{engineStageShort(stage)} <b>{formatQty(done)}</b>/{formatQty(of)}</span>;
}

/** A component: its state and stage pipeline (done of plan), what it waits on; opens its details. */
function ComponentNode({ c, open, onToggle, onOpen, hidden }: { c: MapComponent; open: boolean; onToggle: () => void; onOpen: () => void; hidden: number }) {
  const wait = c.stages.map((s) => waitWords(s.wait)).find(Boolean);
  const count = c.parts.length + c.unrecorded.length;
  return (
    <div className={`bt-node ${stateClass(c.state)}`}>
      <div className="flex items-center justify-between gap-1">
        <button type="button" className="font-bold text-start hover:underline" onClick={onOpen} title="Its stages and what each waits on">{c.component}</button>
        <span className="flex items-center gap-1">
          <PartsStateBadge state={c.state} />
          {count > 0 && <IconButton icon={open ? ChevronDown : ChevronRight} label={open ? `Fold ${c.component}'s parts` : `Show ${c.component}'s parts`} aria-expanded={open} onClick={onToggle} />}
        </span>
      </div>
      <div className="bt-stages">
        {c.stages.length ? c.stages.map((s) => (
          <StageChip key={s.stage} stage={s.stage} state={s.state} done={s.done} of={s.plan} title={`${s.stage}: ${formatQty(s.done)} of ${formatQty(s.plan)} units${s.wait.kind !== "done" ? ` · ${waitWords(s.wait)}` : ""}`} />
        )) : <span className="bt-stage bt-done">All stages done</span>}
      </div>
      {wait && <div className="mt-1 text-fine text-muted">{wait}</div>}
      <div className="mt-0.5 text-label text-muted">{count} part{count === 1 ? "" : "s"}{hidden > 0 ? ` · ${hidden} hidden by the filter` : ""}{c.papers ? ` · ${c.papers} whole-unit paper${c.papers === 1 ? "" : "s"}` : ""}</div>
    </div>
  );
}

/** A part: # and name, pieces per unit, done at each stage, the pieces short for the next unit; opens its drawer. Its
 *  library cut parts fold out under it. */
function PartNode({ p, gap, sel, onOpen, cutOpen, onCut }: { p: MapPart; gap?: string; sel: boolean; onOpen: () => void; cutOpen: boolean; onCut: () => void }) {
  const next = p.stages.find((s) => s.missing) ?? p.stages.find((s) => (s.next ?? 0) > 0);
  const cut = p.line?.cut.length ?? 0;
  return (
    <div className={`bt-node ${stateClass(p.state)} ${gap ? "bt-gap" : ""} ${sel ? "bt-sel" : ""}`}>
      <button type="button" className="bt-hit" onClick={onOpen} title="Its figures, papers and parts map line">
        <span className="flex items-center justify-between gap-1">
          <span><b className="tabnum">{p.no !== null ? `#${p.no}` : ""}</b> {p.name || "—"}</span>
          <span className="text-fine text-muted tabnum whitespace-nowrap">×{formatQty(p.perUnit)}{!p.keyPart && " · not key"}</span>
        </span>
        <span className="bt-stages">
          {p.stages.map((s) => (
            <StageChip key={s.stage} stage={s.stage} state={s.state} done={s.done} of={s.needed} title={`${s.stage}: ${formatQty(s.done)} of ${formatQty(s.needed)} pieces`} />
          ))}
          {gap && <span className="text-fine text-muted">{gap}</span>}
        </span>
        {next && (next.next ?? 0) > 0 && <span className={`block text-fine ${next.missing ? "text-bad-fg font-semibold" : "text-muted"}`}>{formatQty(next.next ?? 0)} short for the next unit at {engineStageShort(next.stage)}</span>}
      </button>
      {cut > 0 && (
        <button type="button" className="bt-cut" aria-expanded={cutOpen} onClick={onCut} title="The Planning library's cut parts it is cut from">
          <Scissors size={11} aria-hidden /> {cut} cut part{cut === 1 ? "" : "s"} {cutOpen ? <ChevronDown size={11} aria-hidden /> : <ChevronRight size={11} aria-hidden />}
        </button>
      )}
    </div>
  );
}

/** The library cut parts a part is cut from (TR). */
function CutLeaves({ cut }: { cut: readonly LinkedPart[] }) {
  return (
    <ul aria-label="Its cut parts in the library">
      {cut.map((c, i) => (
        <li key={`${c.name}|${c.size}|${i}`}>
          <div className="bt-node bt-leaf bt-idle">
            <span className="flex items-center gap-1"><Scissors size={12} aria-hidden /><b>{c.name}</b></span>
            <span className="text-muted">{cutWords(c) || "—"}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** The drawer: a part's figures per stage, its map line and its papers; a component's stages; a library part the map
 *  lacks. The fixes for whom may change the line's parts maps. */
function DrawerBody({ picked, map, line, canEdit, onClose, onFix, onAdd, onHistory }: { picked: Picked; map: BomMap; line: ProductLine; canEdit: boolean; onClose: () => void } & Fixes) {
  const title = pickedTitle(picked);
  const sub = picked.kind === "component" ? `${map.mo ?? map.bom} · component` : picked.kind === "part" ? `${picked.component} · ${map.mo ?? map.bom}` : `${picked.component} · cut part of ${map.bom} in the library`;
  return (
    <div className="flex h-full flex-col">
      <header className="flex items-start justify-between gap-2 border-b px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-md font-bold">{title}</h2>
          <p className="text-fine text-muted">{sub}</p>
        </div>
        <IconButton icon={X} label="Close" onClick={onClose} />
      </header>
      <div className="flex-1 overflow-y-auto px-4 py-3 flex flex-col gap-4">
        {picked.kind === "part" && <PartDetails p={picked.part} component={picked.component} map={map} line={line} canEdit={canEdit} onFix={onFix} onAdd={onAdd} onHistory={onHistory} />}
        {picked.kind === "component" && <ComponentDetails c={picked.component} canEdit={canEdit} onAdd={onAdd} />}
        {picked.kind === "cut" && (
          <>
            <p className="text-sm">This cut part of the library is on no line of {map.bom}&apos;s parts map, so a paper that cuts it is never counted. {cutWords(picked.cut)}.</p>
            {canEdit && <Button variant="primary" icon={Plus} onClick={() => onAdd(picked.component, { name: picked.cut.name, libNames: [picked.cut.name], pcs: picked.cut.qty || 1 })}>Add it to the parts map</Button>}
          </>
        )}
      </div>
    </div>
  );
}

function PartDetails({ p, component, map, line, canEdit, onFix, onAdd, onHistory }: { p: MapPart; component: string; map: BomMap; line: ProductLine; canEdit: boolean } & Fixes) {
  const papers = useMemo(() => map.papers.filter((x) => x.component.toLowerCase() === component.toLowerCase() && p.no !== null && x.partNos.includes(p.no)), [map.papers, component, p.no]);
  const l = p.line;
  return (
    <>
      <KpiStrip tight label="The part">
        <Kpi label="Pcs / unit" value={formatQty(p.perUnit)} />
        <Kpi label="State" value={PARTS_STATE_LOOK[p.state].word} tone={p.state === "missing" ? "text-bad-fg" : ""} />
        <Kpi label="Papers" value={formatQty(papers.length)} hint="Papers that name this Parts #" />
      </KpiStrip>
      {p.stages.length > 0 ? (
        <TableFrame density="own" enlarge={false}>
          <table className="erp-table grid-lines log-table w-full border-collapse">
            <caption className="sr-only">{partWords(p)} at each stage</caption>
            <thead><tr><th scope="col">Stage</th><th scope="col">Needed</th><th scope="col">Done</th><th scope="col">Left</th><th scope="col" title="Pieces still short for the next whole unit">Next unit</th></tr></thead>
            <tbody>
              {p.stages.map((s) => (
                <tr key={s.stage}>
                  <td>{s.stage}</td>
                  <td className="tabnum">{formatQty(s.needed)}</td>
                  <td className="tabnum">{formatQty(s.done)}</td>
                  <td className="tabnum">{formatQty(s.left)}</td>
                  <td className={`tabnum ${s.missing ? "text-bad-fg font-semibold" : ""}`}>{s.next === null ? "—" : formatQty(s.next)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableFrame>
      ) : <p className="text-sm text-muted">No stage of {component} is recorded by Parts # yet: this part shows its figures once a paper names it.</p>}

      <section className="flex flex-col gap-2" aria-label="Its parts map line">
        <h3 className="text-sm font-semibold">Parts map</h3>
        {l ? (
          <>
            <p className="text-sm">{l.model} · {l.component} #{l.partNo ?? "?"} {l.name} · {formatQty(l.pcs ?? 0)} per unit{l.key ? " · key part" : ""}{l.bent ? " · bent" : ""}</p>
            {l.cut.length > 0 && (
              <ul className="flex flex-col gap-0.5 text-fine" aria-label="Its cut parts in the library">
                {l.cut.map((c, i) => <li key={`${c.name}|${i}`}><Scissors size={11} className="inline" aria-hidden /> <b>{c.name}</b> <span className="text-muted">{cutWords(c)}</span></li>)}
              </ul>
            )}
            <div className="flex flex-wrap gap-2">
              {canEdit && <Button size="sm" variant="primary" icon={Pencil} onClick={() => onFix("edit", l)}>Edit the line</Button>}
              {canEdit && <Button size="sm" variant="danger" icon={Ban} onClick={() => onFix("void", l)}>Void the line</Button>}
              <Button size="sm" variant="ghost" icon={History} onClick={() => onHistory(l)}>History</Button>
            </div>
          </>
        ) : (
          <>
            <p className="text-sm text-muted">The papers name this part, but no live line of the map has it.</p>
            {canEdit && <Button size="sm" variant="primary" icon={Plus} onClick={() => onAdd(component, { partNo: p.no, name: p.name, pcs: p.perUnit || 1 })}>Add it to the parts map</Button>}
          </>
        )}
      </section>

      <section className="flex flex-col gap-2" aria-label="Its papers">
        <h3 className="text-sm font-semibold">Papers</h3>
        {papers.length ? (
          <TableFrame density="own" enlarge={false}>
            <table className="erp-table grid-lines log-table w-full border-collapse">
              <caption className="sr-only">Papers of {partWords(p)}</caption>
              <thead><tr><th scope="col">Day</th><th scope="col">Stage</th><th scope="col">Machine</th><th scope="col">MO</th><th scope="col">Pieces</th></tr></thead>
              <tbody>
                {papers.map((x, i) => (
                  <tr key={`${x.day}|${x.shift}|${x.stage}|${x.mo}|${i}`}>
                    <td className="whitespace-nowrap">{x.day ? <Link className="text-brand-ink hover:underline" href={`/log?from=${x.day}&to=${x.day}`} title="The day on the Log">{formatDate(x.day)}</Link> : "—"}{x.shift && <span className="text-muted"> {x.shift}</span>}</td>
                    <td>{x.stage}</td>
                    <td>{x.machine || "—"}</td>
                    <td className="ltr">{x.mo ? <Link className="hover:underline" href={traceHref({ mo: x.mo, line })}>{x.mo}</Link> : "—"}</td>
                    <td className="tabnum">{x.pieces === null ? "—" : formatQty(x.pieces)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableFrame>
        ) : <p className="text-sm text-muted">No paper names this part yet.</p>}
        <p className="text-fine text-muted"><FileText size={11} className="inline" aria-hidden /> A wrong paper is fixed or voided on the Log, a plan quantity on the Plan Tracker.</p>
      </section>
    </>
  );
}

function ComponentDetails({ c, canEdit, onAdd }: { c: MapComponent; canEdit: boolean; onAdd: (component: string) => void }) {
  return (
    <>
      {c.stages.length ? (
        <TableFrame density="own" enlarge={false}>
          <table className="erp-table grid-lines log-table w-full border-collapse">
            <caption className="sr-only">{c.component} at each stage</caption>
            <thead><tr><th scope="col">Stage</th><th scope="col">Plan</th><th scope="col">Done</th><th scope="col">Left</th><th scope="col">Waits on</th></tr></thead>
            <tbody>
              {c.stages.map((s) => (
                <tr key={s.stage}>
                  <td>{s.stage}</td>
                  <td className="tabnum">{formatQty(s.plan)}</td>
                  <td className="tabnum">{formatQty(s.done)}</td>
                  <td className="tabnum">{formatQty(s.left)}</td>
                  <td className="log-wrap text-fine">{waitWords(s.wait) || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableFrame>
      ) : <p className="text-sm">{c.component} is done at every stage.</p>}
      <p className="text-fine text-muted">{c.parts.length} part{c.parts.length === 1 ? "" : "s"} recorded by Parts #{c.unrecorded.length ? `, ${c.unrecorded.length} on the map and not recorded yet` : ""}{c.untaken.length ? `, ${c.untaken.length} library cut part${c.untaken.length === 1 ? "" : "s"} on no line of the map` : ""}.</p>
      {canEdit && <Button variant="primary" icon={Plus} onClick={() => onAdd(c.component)}>Add a part to {c.component}</Button>}
    </>
  );
}
