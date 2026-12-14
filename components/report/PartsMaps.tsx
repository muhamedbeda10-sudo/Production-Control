"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, useTransition, type FormEvent } from "react";
import { ImportMap } from "./ImportMap";
import { Ban, History, Pencil, Plus, Undo2 } from "lucide-react";
import { FilterSelect } from "@/components/FilterControls";
import { HistoryModal } from "@/components/HistoryModal";
import { Modal, ModalActions, ModalSection } from "@/components/Modal";
import { MovedMos } from "@/components/MovedMos";
import { Button, Checkbox, IconButton, Input, Select } from "@/components/primitives";
import { EmptyRow, TableEmpty, TableFrame } from "@/components/DataTable";
import { Badge, IconTag } from "@/components/Badge";
import { useLeaveGuard } from "@/components/useUnsaved";
import { CONFIDENCE_TONE, PartsMapGaps, yesNo } from "@/components/report/PartsMapGaps";
import { readPartsMap, reviewMapLine, saveMapLine } from "@/app/tracker/partsMapActions";
import { formatDateTime, formatQty } from "@/lib/domain/format";
import { LINE_WORD, type ProductLine } from "@/lib/domain/lines";
import { TYPED_SOURCE, type MapLineFields, type PartsMapChange } from "@/lib/tracking/partsMap";
import type { MapLibrary, MapRowView, PartsMapView } from "@/lib/server/partsMap";
import { norm, partWords, type LibraryChoice, type LinkedPart } from "@/lib/tracking/partsMap";

// Admin › Planning library › Parts maps (#386; moved from Plan orders by ADR 0043): any map of the line — a transformer BOM's, or the LV panels' / meter boxes' generic
// map their papers number parts by — with its lines; each line edited, voided (kept, struck through) or put back, and a
// line added, one change at a time: the form, then the review (every MO whose figures move), then Confirm, kept in
// Change history. The transformers' BOMs with no map, seeded from the cutting library, stay below (#268).

/** One change of a map line: a new line (`initial`: fields to start from, a library part the map lacks, #536), or an
 *  edit, void or put back of a line. */
export type MapChange = { kind: "add"; initial?: Partial<MapLineFields> } | { kind: "edit" | "void" | "restore"; row: MapRowView };
type Change = MapChange;
type Reviewed = Extract<Awaited<ReturnType<typeof reviewMapLine>>, { ok: true }>["data"];

const lineWords = (r: { component: string; partNo: number | null; name: string }) => `${r.component} #${r.partNo ?? "?"} ${r.name}`.trim();
const fromOf = (r: MapRowView) => (!r.app ? "Sheet" : r.source === TYPED_SOURCE ? "Typed" : "Library");

export function PartsMaps({ line, initialModel = "" }: { line: ProductLine; initialModel?: string }) {
  const [model, setModel] = useState(initialModel);
  const [view, setView] = useState<PartsMapView | null>(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [change, setChange] = useState<Change | null>(null);
  const [historyOf, setHistoryOf] = useState<{ id: number; title: string } | null>(null);
  const [busy, start] = useTransition();

  const asked = useRef(0);
  const load = useCallback((m: string) => start(async () => {
    const n = ++asked.current;
    const r = await readPartsMap({ line, model: m }).catch(() => ({ ok: false as const, error: "The parts maps could not be read: try again." }));
    if (n !== asked.current) return; // a later pick's answer wins
    if (!r.ok) { setError(r.error); return; }
    setError("");
    setView(r.data); // none picked yet: the server shows the first map, the one with the most lines
  }), [line]);
  useEffect(() => { load(model); }, [load, model]);

  const picked = view?.models.find((m) => m.model === view.model);
  const live = view?.rows.filter((r) => !r.voided).length ?? 0;
  const options = (view?.models ?? []).map((m) => ({
    value: m.model,
    label: `${m.model} · ${m.lines} line${m.lines === 1 ? "" : "s"}${m.orders ? ` · ${m.orders} order${m.orders === 1 ? "" : "s"}` : ""}`,
    group: m.lines ? "With a map" : "No map yet",
  }));
  const saved = (what: string) => { setChange(null); setDone(what); load(model); };
  const withLib = !!view?.library; // a TR map: each line beside its drawings (#391)
  const open = (c: Change) => { setDone(""); setChange(c); };

  return (
    <div className="flex flex-col gap-3">
      <section className="overflow-hidden rounded-lg border" aria-label="A parts map's lines">
        <h3 className="bg-surface-2 px-3 py-2 text-sm font-bold">
          Parts map{view?.model && ` — ${view.model}`}
          <span className="ms-2 text-xs font-normal text-muted">
            {line === "TR" ? "a BOM's Parts # papers count as units by these lines" : `the ${LINE_WORD[line]}' papers number their parts by this map`}
          </span>
        </h3>
        <div className="flex flex-wrap items-center justify-center gap-2 border-t px-3 py-2">
          <FilterSelect label={line === "TR" ? "BOM" : "Map"} required value={view?.model ?? model} onChange={(m) => { setDone(""); setModel(m); }} options={options} allLabel="pick one" disabled={busy && !view} />
          {view?.model && <span className="text-xs text-muted">{live} line{live === 1 ? "" : "s"}{picked?.orders ? ` · ${picked.orders} plan order${picked.orders === 1 ? "" : "s"}` : ""}</span>}
          {view?.model && <Button size="sm" variant="primary" icon={Plus} onClick={() => open({ kind: "add" })} disabled={busy}>Add a line</Button>}
        </div>
        {error && <p role="alert" className="border-t bg-bad-bg px-3 py-2 text-sm font-semibold text-bad-fg">{error}</p>}
        {done && <p role="status" className="border-t bg-ok-bg px-3 py-2 text-sm font-semibold text-ok-fg">{done}</p>}
        {!view && !error && <p className="border-t px-3 py-2 text-sm text-muted" role="status">Reading the parts maps…</p>}
        {view?.model && line==="TR" && !live && !busy && <ImportMap key={view.model} bom={view.model} saved={saved}/>}
        {view?.model && (
          <TableFrame density="own" enlarge={false}>
            <table className="erp-table grid-lines log-table w-full border-collapse">
              <thead>
                <tr><th>Component</th><th>Part #</th><th>Name</th>{withLib && <th title="The cut parts of the cutting library this line is: their drawings, what nesting cuts">Drawings (library)</th>}<th>Pcs per unit</th><th>Key part</th><th>Bent</th><th>Confidence</th><th>From</th><th><span className="sr-only">Actions</span></th></tr>
              </thead>
              <tbody>
                {view.rows.length === 0 && <EmptyRow span={withLib ? 10 : 9}><TableEmpty title="This map has no lines yet" hint={line === "TR" ? "Add its lines here, or seed them from the cutting library below." : "Add its lines here."} /></EmptyRow>}
                {view.rows.map((r) => {
                  const what = lineWords(r);
                  return (
                    <tr key={r.id} className={r.voided ? "log-voided" : ""}>
                      <td>{r.component}</td>
                      <td className="tabnum font-bold">{r.partNo ?? "—"}</td>
                      <td className="log-wrap">{r.name || "—"}{r.changed && <IconTag kind="edited" className="ml-1" title="Changed in the app: its history shows before and after" />}{r.group.length > 0 && <div className="text-xs text-muted" title="A Part group (ADR 0100): its papers count on these single parts by their pieces a unit; it is no part of the unit itself">Group of #{r.group.join(", #")}</div>}</td>
                      {withLib && <td className="log-wrap"><LineLinks row={r} /></td>}
                      <td className="tabnum">{r.pcs ?? "—"}</td>
                      <td>{yesNo(r.key)}</td>
                      <td>{yesNo(r.bent)}</td>
                      <td>{r.confidence ? <Badge tone={CONFIDENCE_TONE[r.confidence] ?? "neutral"}>{r.confidence}</Badge> : "—"}</td>
                      <td className="log-wrap" title={r.source || undefined}>
                        {fromOf(r)}
                        {r.voided && <div className="log-void-note">Voided by {r.voided.by ?? "—"} · {formatDateTime(r.voided.at)}{r.voided.reason ? ` — ${r.voided.reason}` : ""}</div>}
                      </td>
                      <td>
                        <span className="inline-flex items-center gap-0.5">
                          <IconButton icon={History} title="History" label={`History of ${what}`} onClick={() => setHistoryOf({ id: r.id, title: `${view.model} · ${what}` })} />
                          {!r.voided && <IconButton icon={Pencil} title="Edit" label={`Edit ${what}`} onClick={() => open({ kind: "edit", row: r })} />}
                          {r.voided
                            ? <IconButton icon={Undo2} title="Put back" label={`Put back ${what}`} onClick={() => open({ kind: "restore", row: r })} />
                            : <IconButton icon={Ban} danger title="Void (kept, struck through, left out of the figures)" label={`Void ${what}`} onClick={() => open({ kind: "void", row: r })} />}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableFrame>
        )}
        {view?.library && <LibraryGaps library={view.library} />}
      </section>
      {line === "TR" && <PartsMapGaps onSaved={() => load(model)} />}
      {change && view?.model && <MapChangeModal line={line} model={view.model} parts={view.parts} library={view.library?.parts ?? null} change={change} onClose={() => setChange(null)} onSaved={saved} />}
      {historyOf && <HistoryModal title={historyOf.title} query={`table=TrackRow&id=${historyOf.id}`} onClose={() => setHistoryOf(null)} />}
    </div>
  );
}

/** Each kind of change: its icon, its words before (the popup's title) and after (the note once saved). */
const KIND = {
  add: { icon: Plus, verb: "Add", done: "added", figures: "the figures count it now" },
  edit: { icon: Pencil, verb: "Edit", done: "saved", figures: "the figures count it now" },
  void: { icon: Ban, verb: "Void", done: "voided", figures: "the figures leave it out now" },
  restore: { icon: Undo2, verb: "Put back", done: "put back", figures: "the figures count it now" },
} as const;

const BLANK: MapLineFields = { component: "", partNo: null, name: "", pcs: 1, key: false, bent: false, libNames: [] };
const fieldsOf = (r: MapRowView): MapLineFields => ({ component: r.component, partNo: r.partNo, name: r.name, pcs: r.pcs, key: r.key, bent: r.bent, libNames: r.libNames });
const numOf = (v: string) => (v.trim() === "" ? null : Number(v));

/** One change of a map line: the form (an edit's or a new line's fields, a void's reason), then the review (the MOs
 *  whose figures move), then Confirm. Nothing is written before Confirm; a review taken before another change is asked
 *  again. Also opened from the BoM map's part drawer (#536). */
export function MapChangeModal({ line, model, parts, library, change, onClose, onSaved }: { line: ProductLine; model: string; parts: readonly string[]; library: readonly LibraryChoice[] | null; change: Change; onClose: () => void; onSaved: (what: string) => void }) {
  const first = change.kind === "add" ? { ...BLANK, ...change.initial } : fieldsOf(change.row);
  const [fields, setFields] = useState<MapLineFields>(first);
  const [reason, setReason] = useState("");
  const [review, setReview] = useState<Reviewed | null>(null);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const formId = useId();
  const typing = change.kind === "add" || change.kind === "edit";
  const typed = (typing && JSON.stringify(fields) !== JSON.stringify(first)) || reason.trim() !== "";
  const { guard, dialog: leaveDialog } = useLeaveGuard(typed && (typing ? "The line typed here" : "The reason typed here"));

  const input: PartsMapChange = change.kind === "add" ? { kind: "add", line, model, fields } : change.kind === "edit" ? { kind: "edit", line, id: change.row.id, fields } : { kind: change.kind, line, id: change.row.id };
  const k = KIND[change.kind];
  const what = change.kind === "add" ? "a line" : lineWords(change.row);
  const title = change.kind === "add" ? `Add a line to ${model}` : `${k.verb} ${what}`;
  const set = <K extends keyof MapLineFields>(k: K, v: MapLineFields[K]) => { setReview(null); setFields((f) => ({ ...f, [k]: v })); };
  const choices = fields.component && !parts.includes(fields.component) ? [fields.component, ...parts] : parts;

  const submit = (e: FormEvent) => { e.preventDefault(); if (review) doSave(); else doReview(); };
  const doReview = () => start(async () => {
    setError("");
    const r = await reviewMapLine({ change: input }).catch(() => ({ ok: false as const, error: "The review could not be made: try again." }));
    if (r.ok) setReview(r.data); else setError(r.error);
  });
  const doSave = () => review && start(async () => {
    setError("");
    const r = await saveMapLine({ change: input, at: review.at, reason }).catch(() => ({ ok: false as const, code: undefined, error: "Not saved: check your connection and try again." }));
    if (r.ok) {
      onSaved(`${change.kind === "add" ? `${fields.component} #${fields.partNo} added to ${model}` : `${what} ${k.done}`}: ${k.figures}.`);
      return;
    }
    setError(r.error);
    if (r.code === "stale") setReview(null);
  });

  return (
    <Modal title={title} sub={`${line === "TR" ? "BOM" : "Map"} ${model}`} icon={k.icon} tone={change.kind === "void" ? "danger" : "brand"} busy={pending} onClose={() => guard(onClose)} width="max-w-2xl">
      {leaveDialog}
      <form id={formId} onSubmit={submit}>
        {typing && (
          <ModalSection title="The line" hint="Component from the line's parts list; a part # once per component on this map.">
            <div className="fix-grid">
              <label>Component<Select compact required value={fields.component} onChange={(e) => set("component", e.target.value)}>
                <option value="">-</option>
                {choices.map((p) => <option key={p} value={p}>{p}</option>)}
              </Select></label>
              <label>Part #<Input compact type="number" inputMode="numeric" min={1} step={1} required value={fields.partNo ?? ""} onChange={(e) => set("partNo", numOf(e.target.value))} /></label>
              <label>Name<Input compact type="text" required maxLength={120} value={fields.name} onChange={(e) => set("name", e.target.value)} /></label>
              <label>Pcs per unit<Input compact type="number" inputMode="decimal" min={0} step="any" required value={fields.pcs ?? ""} onChange={(e) => set("pcs", numOf(e.target.value))} /></label>
            </div>
            <div className="mt-2 flex flex-wrap justify-center gap-4">
              <Checkbox label="Key part" hint="a unit is made of its key parts" checked={fields.key} onChange={(e) => set("key", e.target.checked)} />
              <Checkbox label="Bent" hint="its bending is its cutting" checked={fields.bent} onChange={(e) => set("bent", e.target.checked)} />
            </div>
          </ModalSection>
        )}
        {typing && library && (
          <ModalSection title="Drawings (cutting library)" hint="The BOM's cut parts this line is: what nesting cuts for it. Their pieces per unit should add up to the line's.">
            <LibraryPick library={library} component={fields.component} picked={fields.libNames ?? []} onChange={(l) => set("libNames", l)} />
          </ModalSection>
        )}
        {change.kind !== "restore" && (
          <label className="fix-reason">{change.kind === "void" ? "Why is it voided?" : "Why (optional)"}
            <input className="ctl w-full" type="text" value={reason} onChange={(e) => { setReason(e.target.value); if (change.kind === "void") setReview(null); }} placeholder={change.kind === "void" ? "Not a part of this BOM, a line twice…" : "What was wrong"} maxLength={300} />
          </label>
        )}
      </form>
      {review && (
        <ModalSection title="What it changes" hint="The engine run with and without it, every MO whose figures move.">
          <MovedMos moved={review.moved} />
        </ModalSection>
      )}
      {error && <p className="text-sm font-semibold text-bad-fg" role="alert">{error}</p>}
      <ModalActions>
        <Button variant="ghost" onClick={() => guard(onClose)} disabled={pending}>Cancel</Button>
        {review
          ? <Button type="submit" form={formId} variant={change.kind === "void" ? "danger-solid" : "primary"} busy={pending} busyLabel="Saving…">Confirm</Button>
          : <Button type="submit" form={formId} variant="primary" busy={pending} busyLabel="Checking…" disabled={change.kind === "void" && !reason.trim()}>Review</Button>}
      </ModalActions>
    </Modal>
  );
}

/** A library part in a few words: its name, its pieces per unit (when not 1), then its drawing's size and material. */
function PartLabel({ p }: { p: LinkedPart }) {
  const words = partWords(p);
  return <><b>{p.name}</b>{p.qty !== 1 && <span className="tabnum"> ×{formatQty(p.qty)}</span>}{words && <span className="text-muted"> · {words}</span>}</>;
}

/** A TR line's drawings in the library (#391): each linked cut part with its size and pieces per unit; a name the
 *  library does not have; and the library's pieces when they do not add up to the line's. */
function LineLinks({ row }: { row: MapRowView }) {
  const l = row.link;
  if (!l) return <>—</>;
  if (!l.parts.length && !l.unknown.length) return <Badge tone="warning" title="No drawing of the cutting library is linked: nesting cannot cut this part">No drawing</Badge>;
  return (
    <span className="flex flex-col gap-0.5">
      {l.parts.map((p, i) => <span key={`${p.name}|${i}`} className="text-fine"><PartLabel p={p} /></span>)}
      {l.unknown.map((n) => <Badge key={n} tone="danger" title="This name is not a cut part of this BOM in the cutting library">{n}: not in the library</Badge>)}
      {l.libPcs !== null && row.pcs !== null && l.libPcs !== row.pcs && <Badge tone="warning" title="The linked drawings' pieces per unit do not add up to the line's">Library: {formatQty(l.libPcs)} per unit</Badge>}
    </span>
  );
}

/** The BOM's cut parts no live line takes (a drawing the papers never count). */
function LibraryGaps({ library }: { library: MapLibrary }) {
  if (!library.parts.length) return <p className="border-t px-3 py-2 text-sm text-muted">The cutting library has no cut parts for this BOM: add them under Cut parts to link its drawings.</p>;
  if (!library.untaken.length) return <p className="border-t px-3 py-2 text-sm text-ok-fg">Every cut part of this BOM in the library is on a line.</p>;
  return (
    <div className="border-t px-3 py-2 text-sm">
      <p className="font-semibold text-warn-fg">{library.untaken.length} cut part{library.untaken.length === 1 ? "" : "s"} of the library on no line: their papers are not counted and nesting from orders leaves them out. Link each one on its line (Edit).</p>
      <ul className="mt-1 flex flex-wrap justify-center gap-x-4 gap-y-1 text-fine">
        {library.untaken.map((p, i) => <li key={`${p.name}|${i}`}><PartLabel p={p} /></li>)}
      </ul>
    </div>
  );
}

/** The BOM's cut parts to link a line to (its component's first), ticked when linked; a linked name the library lacks
 *  stays listed to untick. */
function LibraryPick({ library: all, component, picked, onChange }: { library: readonly LibraryChoice[]; component: string; picked: readonly string[]; onChange: (names: string[]) => void }) {
  const library = useMemo(() => { const own = (c: LibraryChoice) => Number(c.components.includes(norm(component))); return [...all].sort((a, b) => own(b) - own(a)); }, [all, component]);
  const on = new Set(picked.map(norm));
  const stray = picked.filter((n) => !library.some((p) => norm(p.name) === norm(n)));
  const toggle = (name: string, yes: boolean) => onChange(yes ? [...picked, name] : picked.filter((n) => norm(n) !== norm(name)));
  const sum = library.filter((p) => on.has(norm(p.name))).reduce((t, p) => t + p.qty, 0);
  return (
    <div className="flex flex-col gap-1">
      <div className="grid gap-1 sm:grid-cols-2">
        {library.map((p) => <Checkbox key={p.name} label={`${p.name}${p.qty !== 1 ? ` ×${formatQty(p.qty)}` : ""}`} hint={p.words.join(" | ") || undefined} checked={on.has(norm(p.name))} onChange={(e) => toggle(p.name, e.target.checked)} />)}
        {stray.map((n) => <Checkbox key={n} label={`${n} (not in the library)`} checked onChange={() => toggle(n, false)} />)}
      </div>
      {picked.length > 0 && <p className="text-fine text-muted">The ticked drawings make <b className="tabnum">{formatQty(sum)}</b> pieces per unit.</p>}
    </div>
  );
}
