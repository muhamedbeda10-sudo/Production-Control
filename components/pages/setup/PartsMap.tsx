"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { Ban, History as HistoryIcon, MoreHorizontal, Pencil, Plus, Undo2 } from "lucide-react";
import { Badge, Beside, Button, Combobox, Empty, Failed, Field, Fold, IconButton, Loading, Menu, Notice, SearchInput, Segmented, Textarea, TreeTable, useToast, type MenuEntry } from "hadi-ui";
import { pasteBomMap, readMapOrders, readPartsMap } from "@/app/orders/partsMapActions";
import { MovedOrders } from "@/components/pages/MovedOrders";
import { useUnsaved } from "@/components/useUnsaved";
import { componentName } from "@/lib/domain/componentName";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import type { ProductLine } from "@/lib/domain/lines";
import type { MapRowView, PartsMapView } from "@/lib/server/partsMap";
import { mapTreeOf, TYPED_SOURCE } from "@/lib/tracking/partsMap";
import { enoughStages } from "@/lib/tracking/partsEnough";
import type { MovedMo } from "@/lib/tracking/recordingLog";
import type { MapChange } from "./MapChange";
import { NamedPart } from "@/components/pages/PartSign";
import { YesNo } from "./drawn";
import { mapLineWords } from "./tableWords";
import { Strip } from "@/components/pages/strip/Strip";
import { useAddress } from "@/components/pages/useAddress";
import { Choice } from "@/components/pages/strip/Choice";

const BomTreeView = dynamic(() => import("@/components/pages/tree/BomTreeView").then((m) => m.BomTreeView), { ssr: false, loading: () => <Loading rows={8} /> });
const PartsEnough = dynamic(() => import("@/components/pages/PartsEnough").then((m) => m.PartsEnough), { ssr: false });
const MapChangeDialog = dynamic(() => import("./MapChange").then((m) => m.MapChangeDialog), { ssr: false });
const MapLineHistory = dynamic(() => import("./MapLineHistory").then((m) => m.MapLineHistory), { ssr: false });

// A parts map (#386, #1194, #1289): a component, its lines, and a Part group's single parts under it. Each line edited,
// voided (kept, struck through) or put back, a line added, each shown with the orders it moves before it is saved. The
// same table on Setup and in one order. The BoMs with no map, or a map with gaps, stand on Map gaps.

const NONE = "–";
const yesNo = (v: boolean) => (v ? "Yes" : "No");
const fromOf = (r: MapRowView) => (!r.app ? "The planning sheet" : r.source === TYPED_SOURCE ? "Typed here" : "The parts library");
const KEEPS = { all: "Every line", key: "Key parts", bent: "Bent parts", unsure: "Not sure of", changed: "Changed here", voided: "Voided" } as const;
type Keep = keyof typeof KEEPS;

const keeps: Record<Keep, (r: MapRowView) => boolean> = { all: () => true, key: (r) => r.key && !r.voided, bent: (r) => r.bent && !r.voided, unsure: (r) => r.confidence === "Low" && !r.voided, changed: (r) => r.changed, voided: (r) => !!r.voided };

/** A row of the tree: a component, or a line under it (a Part group holds its single parts). */
type Node = { id: string; component: string; count: number; row?: undefined; inside: Node[] } | { id: string; row: MapRowView; inside: Node[] };

export function PartsMap({ line, model, mo = "", onModel, views, lines, onChanged, onHistory }: {
  line: ProductLine;
  /** The BoM (or the line's own map) asked for; "" the one with the most lines. */ model: string;
  /** Another map picked; without it the map is the one the order's (or the BoM's) papers count by, named and not picked. */ mo?: string; onModel?: (model: string) => void;
  views?: ReactNode; lines?: ReactNode; onChanged?: () => void;
  /** Opens a line's history in the page's own panel, where the map is a part of a page that has one. */ onHistory?: (row: MapRowView) => void;
}) {
  const picks = !!onModel; // Setup picks any map; an order shows its own
  const [view, setView] = useState<PartsMapView | null>(null), [error, setError] = useState(""), [busy, start] = useTransition(), toast = useToast();
  const [q, setQ] = useState(""), [component, setComponent] = useState(""), [keep, setKeep] = useState<Keep>("all");
  const [face, setFace] = useAddress("face"), made = face === "made", lined = face === "lines" || !picks; // Setup opens on the tree; its lines as a table, or what its orders have made, in its place
  const [change, setChange] = useState<MapChange | null>(null), [historyOf, setHistoryOf] = useState<MapRowView | null>(null), asked = useRef(0);
  const load = useCallback(() => start(async () => {
    const n = ++asked.current, r = await readPartsMap({ line, model, ...(picks ? {} : { counts: { mo } }) }).catch(() => ({ ok: false as const, error: "Check your connection and try again." }));
    if (n !== asked.current) return; // a later pick's answer wins
    if (r.ok) { setError(""); setView(r.data); } else setError(r.error);
  }), [line, model, mo, picks]);
  useEffect(() => { load(); }, [load]);

  const rows = useMemo(() => view?.rows ?? [], [view]), needle = q.trim().toLowerCase(), narrowed = !!needle || !!component || keep !== "all";
  const shown = rows.filter((r) => keeps[keep](r) && (!component || r.component === component) && (!needle || [componentName(r.component), String(r.partNo ?? ""), r.name, ...r.libNames].some((x) => x.toLowerCase().includes(needle))));
  const line2 = (l: { row: MapRowView; parts: MapRowView[] }): Node => ({ id: String(l.row.id), row: l.row, inside: l.parts.map((p) => ({ id: `${l.row.id}|${p.id}`, row: p, inside: [] })) });
  const tree: Node[] = mapTreeOf(rows, shown).map((c) => ({ id: c.component, component: c.component, count: c.lines.length, inside: c.lines.map(line2) }));
  const found = !!needle || keep !== "all"; // what is looked for may stand inside a group: they open
  const live = rows.filter((r) => !r.voided).length, orders = view?.models.find((m) => m.model === view.model)?.orders ?? null;
  const other = !!model && !!view?.model && view.model.toUpperCase() !== model.trim().toUpperCase();
  const done = (what: string) => { setChange(null); toast(what); load(); onChanged?.(); };
  const menu = (r: MapRowView): MenuEntry[] => [
    ...(r.voided ? [{ label: "Put back", icon: <Undo2 size={16} />, onSelect: () => setChange({ kind: "restore", row: r }) }] : [{ label: "Edit", icon: <Pencil size={16} />, onSelect: () => setChange({ kind: "edit", row: r }) }]),
    { label: "History", icon: <HistoryIcon size={16} />, onSelect: () => (onHistory ?? setHistoryOf)(r) },
    ...(r.voided ? [] : ["line" as const, { label: "Void", icon: <Ban size={16} />, danger: true, onSelect: () => setChange({ kind: "void", row: r }) }]),
  ];
  const get = (f: (r: MapRowView) => string | number | null) => (n: Node) => (n.row ? f(n.row) : null);
  const cell = (f: (r: MapRowView) => ReactNode) => function LineCell(n: Node) { return n.row ? f(n.row) : <></>; }; // a component's row says its name alone
  const reset = () => { setQ(""); setComponent(""); setKeep("all"); };

  const hasOrders = picks && !!orders, treed = !lined && !(made && hasOrders);
  const body = made && hasOrders && view?.model ? <MapOrders key={`${line}|${view.model}|${view.at}`} line={line} model={view.model} />
    : error ? <Failed title="The parts map did not open" onRetry={load}>{error}</Failed>
    : !view ? <Loading />
    : !view.model ? <Empty title={model ? `${model} has no parts map` : "No parts map on this line yet"}>A map comes with its BoM&apos;s plan, or ask Claude to bring it in.</Empty>
    : treed && (live > 0 || line !== "TR") ? <BomTreeView key={`${line}|${view.model}`} line={line} bom={view.model} stamp={view.at} canMap onChanged={() => { load(); onChanged?.(); }} />
    : <>
      <p className="new-map-says"><b>{view.model}</b> <span className="hd-muted">{formatFigure(live)} {live === 1 ? "line" : "lines"}{orders ? `, ${formatFigure(orders)} plan ${orders === 1 ? "order" : "orders"}` : ""}{other && live > 0 && `. The papers of ${model} count by it.`}</span></p>
      {line === "TR" && !live && !busy && <PasteMap key={view.model} bom={view.model} onSaved={done} />}
      {tree.length ? <div className="new-map" aria-busy={busy || undefined}><TreeTable key={found ? "found" : "all"} name="parts-map" label={`Parts map of ${view.model}`} rows={tree} rowKey={(n) => n.id} under={(n) => (n.inside.length ? n.inside : undefined)} startOpen={found ? 2 : 1}
        columns={[
          { id: "name", header: "Part", width: 370, value: (n) => (n.row ? n.row.name : componentName(n.component)), cell: (n) => (!n.row ? <NamedPart part={n.component ?? ""}><b>{componentName(n.component)} <span className="hd-muted">{n.count} {n.count === 1 ? "line" : "lines"}</span></b></NamedPart>
            : <span className="new-named"><span className="new-two"><span data-voided={n.row.voided ? "" : undefined}>{n.row.partNo !== null && <b>{n.row.partNo}</b>} {n.row.name || NONE}{n.row.group.length > 0 && <> <Badge>{n.row.group.length} {n.row.group.length === 1 ? "part" : "parts"} in it</Badge></>}</span>
              {n.row.voided && <span className="hd-muted">Voided{n.row.voided.by ? ` by ${n.row.voided.by}` : ""}, {formatDayShort(n.row.voided.at.slice(0, 10))}{n.row.voided.reason ? `: ${n.row.voided.reason}` : ""}</span>}</span><Menu align="end" items={menu(n.row)} trigger={<IconButton label={`Change ${mapLineWords(n.row)}`} tip={false} icon={<MoreHorizontal size={16} aria-hidden />} />} /></span>) },
          ...(line === "TR" ? [{ id: "drawings", header: "Drawings", width: 260, value: get((r) => r.libNames.join(" / ") || null), cell: cell((r) => <span className="new-wrap">{r.libNames.join(" / ") || NONE}</span>) }] : []),
          { id: "pcs", header: "Pieces a unit", kind: "number" as const, width: 110, value: get((r) => r.pcs), cell: cell((r) => (r.pcs === null ? NONE : formatFigure(r.pcs))) },
          { id: "key", header: "Key part", width: 90, value: get((r) => yesNo(r.key)), cell: cell((r) => <YesNo yes={!!r.key} />) },
          { id: "bent", header: "Bent", width: 75, value: get((r) => yesNo(r.bent)), cell: cell((r) => <YesNo yes={!!r.bent} />) },
          { id: "from", header: "Comes from", width: 170, value: get(fromOf), cell: cell((r) => <span className="new-two" title={[r.source, r.confidence && `Confidence: ${r.confidence}`].filter(Boolean).join(". ") || undefined}><span>{fromOf(r)}</span>{(r.changed || r.confidence === "Low") && <span className="hd-muted">{[r.changed && "changed here", r.confidence === "Low" && "not sure of it"].filter(Boolean).join(", ")}</span>}</span>) },
        ]} /></div>
        : narrowed ? <Empty title="No line matches" action={<Button onClick={reset}>Clear the filters</Button>}>Another word or choice has some.</Empty>
        : <Empty title="This map has no lines yet">{line === "TR" ? "Add its lines here, or paste the approved map above." : "Add its lines here."}</Empty>}
    </>;
  const narrows = !(made && hasOrders) && !treed, on = [needle, component, keep !== "all"].filter(Boolean).length;
  const search = { label: "Search in this map", placeholder: "Part, number or drawing", value: q, onChange: setQ };
  const add = view?.model && <Button variant="main" icon={<Plus size={16} aria-hidden />} onClick={() => setChange({ kind: "add" })}>Add a line</Button>;
  const maps = onModel && <>
    <Field hideLabel label={line === "TR" ? "BoM" : "Map"}><Combobox label={line === "TR" ? "BoM" : "Map"} value={view?.model ?? (model || null)} placeholder="Pick a map" options={(view?.models ?? []).map((m) => ({ value: m.model, label: m.model }))} onChange={(v) => { if (v) { reset(); onModel(v); } }} /></Field>
    <span className="strip-one"><Segmented label="Show" value={treed ? "tree" : made ? "made" : "lines"} onChange={(v) => setFace(v === "tree" ? "" : v)} options={[{ value: "tree", label: "Tree" }, { value: "lines", label: "Its lines" }, ...(hasOrders ? [{ value: "made", label: "Enough for" }] : [])]} /></span>
  </>;
  const narrow = narrows && <>
    <Choice label="Component" all="Every component" value={component} onChange={setComponent} options={[...new Set(rows.map((r) => r.component))].map((c) => ({ value: c, label: componentName(c) }))} />
    <Choice label="Which lines" all={KEEPS.all} value={keep === "all" ? "" : keep} onChange={(k) => setKeep((k || "all") as Keep)} options={(Object.keys(KEEPS) as Keep[]).filter((k) => k !== "all").map((k) => ({ value: k, label: KEEPS[k] }))} />
  </>;
  const map = (
    <div className="new-map-page">
      {views ? <Strip label="Parts map" views={views} line={lines} filters={<>{maps}{narrow}</>} find={narrows ? search : undefined} on={on} onClear={reset} actions={add} />
        : <div className="strip"><div className="strip-filters" role="group" aria-label="Parts map: filters">{narrow}{add}<SearchInput {...search} /></div></div>}
      <div className="new-map-body">{body}</div>
      {change && view?.model && <MapChangeDialog line={line} model={view.model} parts={view.parts} change={change} onClose={() => setChange(null)} onSaved={done} />}
    </div>
  );
  // Setup opens a line's history beside the whole page; one order has one panel, its own
  return onHistory ? map : <Beside name="parts-map" panel={historyOf && <MapLineHistory row={historyOf} model={view?.model} onClose={() => setHistoryOf(null)} />}>{map}</Beside>;
}

/** What the orders of a map on the plan have made of its parts (#1333): read when it is asked for. */
function MapOrders({ line, model }: { line: ProductLine; model: string }) {
  const [got, setGot] = useState<Awaited<ReturnType<typeof readMapOrders>> | null>(null), [again, setAgain] = useState(0);
  useEffect(() => { let on = true; void readMapOrders({ line, model }).catch(() => ({ ok: false as const, error: "Check your connection and try again." })).then((r) => { if (on) setGot(r); }); return () => { on = false; }; }, [line, model, again]);
  if (!got) return <Loading rows={6} />;
  if (!got.ok) return <Failed title="What its orders have made did not open" onRetry={() => { setGot(null); setAgain((n) => n + 1); }}>{got.error}</Failed>;
  const o = got.data;
  if (!o || !enoughStages(o.needs).length) return <Empty title={o ? "No part of it is counted by its number" : "No order of this map is on the plan"}>{o ? "Its papers write whole components." : "It shows once an order comes."}</Empty>;
  return <PartsEnough always needs={o.needs} line={line} note={`${formatFigure(o.orders)} order${o.orders === 1 ? "" : "s"} of ${model} on the plan, papers to ${formatDayShort(o.day)}`} />;
}

/** A transformer BoM with no line yet: its whole approved map pasted from Excel, shown with the orders it moves first. */
function PasteMap({ bom, onSaved }: { bom: string; onSaved: (what: string) => void }) {
  const [data, setData] = useState(""), [error, setError] = useState(""), [busy, start] = useTransition(), [seen, setSeen] = useState<{ sig: string; at: number; count: number; moved: MovedMo[] } | null>(null);
  useUnsaved(data.trim() !== "" && "The map pasted here");
  const go = () => start(async () => {
    const r = await pasteBomMap({ bom, data, confirm: seen && { sig: seen.sig, at: seen.at } }).catch(() => ({ ok: false as const, error: "Not saved: check your connection and try again." }));
    if (!r.ok) { setError(r.error); setSeen(null); return; }
    setError("");
    if ("review" in r.data) setSeen(r.data.review ?? null); else onSaved(`${r.data.lines} lines are on ${bom}`);
  });
  return (
    <Fold title="Paste the whole map from Excel">
      <div className="new-change">
        <Field label="BoM, component, part number, name, pieces a unit, key, bent" hint="The approved rows without their heads; Yes or No for the last two. With no key marked, every part of the component is needed."><Textarea rows={5} disabled={busy} value={data} onChange={(e) => { setData(e.target.value); setSeen(null); setError(""); }} /></Field>
        {error && <Notice tone="danger">{error}</Notice>}
        {seen && <Notice tone="info"><b>{formatFigure(seen.count)} lines</b><MovedOrders moved={seen.moved} /></Notice>}
        <div className="new-actions"><Button variant="main" busy={busy} disabled={!data.trim()} onClick={go}>{seen ? `Save the map of ${bom}` : "See what it changes"}</Button></div>
      </div>
    </Fold>
  );
}
