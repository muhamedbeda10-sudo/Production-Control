"use client";

import { componentName } from "@/lib/domain/componentName";
import { Fragment, useCallback, useEffect, useId, useRef, useState, useTransition, type Dispatch, type FormEvent, type SetStateAction } from "react";
import { ImportMap } from "./ImportMap";
import { Ban, ChevronDown, ChevronRight, History, Pencil, Plus, Undo2 } from "lucide-react";
import { FilterSelect } from "@/components/FilterControls";
import { LiftedBar, TopActions } from "@/components/LiftedBar";
import { HistoryModal } from "@/components/HistoryModal";
import { Modal, ModalActions, ModalSection } from "@/components/Modal";
import { MovedMos } from "@/components/MovedMos";
import { Button, Checkbox, IconButton, Input, Select } from "@/components/primitives";
import { ColTh, EmptyRow, TableEmpty, TableFrame, useSheet } from "@/components/DataTable";
import type { SheetCols } from "@/lib/domain/sheet";
import { Badge, IconTag } from "@/components/Badge";
import { useLeaveGuard } from "@/components/useUnsaved";
import { readPartsMap, reviewMapLine, saveMapLine } from "@/app/tracker/partsMapActions";
import { formatDateTime } from "@/lib/domain/format";
import { LINE_WORD, type ProductLine } from "@/lib/domain/lines";
import { TYPED_SOURCE, mapTreeOf, type MapLineFields, type PartsMapChange } from "@/lib/tracking/partsMap";
import type { MapRowView, PartsMapView } from "@/lib/server/partsMap";

// Setup › Configuration › Parts maps (#386; moved from Plan orders by ADR 0043): any map of the line — a transformer BOM's, or the LV panels' / meter boxes' generic
// map their papers number parts by — with its lines; each line edited, voided (kept, struck through) or put back, and a
// line added, one change at a time: the form, then the review (every MO whose figures move), then Confirm, kept in
// Change history. The BoMs with no map are listed once, on Configuration › Gaps › Map gaps (#714, #1054).

/** One change of a map line: a new line (`initial`: fields to start from, #536), or an edit, void or put back of a
 *  line. */
export type MapChange = { kind: "add"; initial?: Partial<MapLineFields> } | { kind: "edit" | "void" | "restore"; row: MapRowView };
type Change = MapChange;
type Reviewed = Extract<Awaited<ReturnType<typeof reviewMapLine>>, { ok: true }>["data"];

const lineWords = (r: { component: string; partNo: number | null; name: string }) => `${componentName(r.component)} #${r.partNo ?? "?"} ${r.name}`.trim();
const fromOf = (r: MapRowView) => (!r.app ? "Sheet" : r.source === TYPED_SOURCE ? "Typed" : "Library");
/** The heads' sort and filter (Beda 15-12: every table filters from its column heads). */
export const MAP_COLS: SheetCols<MapRowView> = {
  component: (r) => componentName(r.component), partNo: (r) => r.partNo, name: (r) => r.name, drawings: (r) => r.libNames.join(" / "), pcs: (r) => r.pcs,
  key: (r) => yesNo(r.key), bent: (r) => yesNo(r.bent), confidence: (r) => r.confidence, from: fromOf,
};
const NO_ROWS: MapRowView[] = [];
/** Adds `v` to a set state, or takes it out. */
function flip<T>(set: Dispatch<SetStateAction<Set<T>>>, v: T) { set((s) => { const n = new Set(s); if (n.has(v)) n.delete(v); else n.add(v); return n; }); }
export const yesNo = (v: boolean) => (v ? "Yes" : "No");
/** A map line's confidence as a badge: the old library seed's High / Medium / Low, or Typed (a person said so). */
export const CONFIDENCE_TONE: Record<string, "success" | "warning" | "neutral" | "info"> = { High: "success", Medium: "neutral", Low: "warning", Typed: "info" };

export function PartsMaps({ line, initialModel = "", head, inline = false }: { line: ProductLine; initialModel?: string; /** The page's line switch, first in the bar. */ head?: React.ReactNode;
  /** Shown inside another screen (Trace's Parts map tab, the Parts window; #1172): its bar is its own row, not lifted into the top bar. */
  inline?: boolean }) {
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
  // the map's code only, searched as typed (Beda 16-12, #1054): its lines and orders sit beside the pick
  const options = (view?.models ?? []).map((m) => ({ value: m.model, label: m.model }));
  const saved = (what: string) => { setChange(null); setDone(what); load(model); };
  const withDrawings = line === "TR"; // a TR map: each line's drawings by name (#391)
  const sheet = useSheet(view?.rows ?? NO_ROWS, MAP_COLS, "library.maps");
  const open = (c: Change) => { setDone(""); setChange(c); };
  const Bar = inline ? InlineBar : LiftedBar, Actions = inline ? InlineActions : TopActions;
  // the tree (#1194): the components shut and the groups whose fold was flipped from its start (shut, or open when a
  // filter kept only some of its parts)
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [toggled, setToggled] = useState<Set<number>>(new Set());
  const span = withDrawings ? 10 : 9;
  /** One map line's row; a Part group's with its fold, a group's single part (`under` = its group) indented under it. */
  const lineRow = (r: MapRowView, fold: { open: boolean; count: number; toggle: () => void } | null, under?: number) => {
    const what = lineWords(r), Fold = fold?.open ? ChevronDown : ChevronRight;
    return (
      <tr key={under ? `${under}|${r.id}` : r.id} className={`${under ? "trace-sub " : ""}${r.voided ? "log-voided" : ""}`}>
        <td />
        <td className={`tabnum ${under ? "" : "font-bold"}`}>{r.partNo ?? "—"}</td>
        <td className={`log-wrap ${under ? "ps-8" : ""}`}>
          {fold
            ? <button type="button" className="inline-flex items-center gap-1 text-left hover:underline" aria-expanded={fold.open} onClick={fold.toggle} title={`A Part group (ADR 0100): its papers count on its single parts by their pieces a unit. ${fold.open ? "Hide" : "Show"} its parts`}><Fold size={14} aria-hidden className="shrink-0" />{r.name || "—"}<span className="text-xs text-muted font-normal">· {fold.count} part{fold.count === 1 ? "" : "s"}</span></button>
            : <>{under && <span aria-hidden>↳ </span>}{r.name || "—"}</>}
          {r.changed && <IconTag kind="edited" className="ml-1" title="Changed in the app: its history shows before and after" />}
        </td>
        {withDrawings && <td className="log-wrap text-fine">{r.libNames.join(" / ") || "—"}</td>}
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
            <IconButton icon={History} title="History" label={`History of ${what}`} onClick={() => setHistoryOf({ id: r.id, title: `${view?.model ?? ""} · ${what}` })} />
            {!r.voided && <IconButton icon={Pencil} title="Edit" label={`Edit ${what}`} onClick={() => open({ kind: "edit", row: r })} />}
            {r.voided
              ? <IconButton icon={Undo2} title="Put back" label={`Put back ${what}`} onClick={() => open({ kind: "restore", row: r })} />
              : <IconButton icon={Ban} danger title="Void (kept, struck through, left out of the figures)" label={`Void ${what}`} onClick={() => open({ kind: "void", row: r })} />}
          </span>
        </td>
      </tr>
    );
  };

  return (
    <div className="flex flex-col gap-3">
      {/* the map's picker is the page's filter bar (the top bar's second row) and Add a line its action: no header card (Beda 15-12) */}
      <Bar className="no-print toolbar toolbar-row">
        {head}
        {inline
          // inside Trace / the Parts window the map is the order's: named, not picked; a BoM with no map of its own shows the map its papers count by
          ? view?.model && <span className="text-sm font-bold ltr">{view.model}{initialModel && view.model.toUpperCase() !== initialModel.trim().toUpperCase() && <span className="ms-2 text-xs font-normal text-muted">{initialModel} has no map of its own: its papers count by this one</span>}</span>
          : <FilterSelect label={line === "TR" ? "BOM" : "Map"} required value={view?.model ?? model} onChange={(m) => { setDone(""); setModel(m); }} options={options} allLabel="pick one" disabled={busy && !view} />}
        {view?.model && <span className="text-xs text-muted whitespace-nowrap" title={line === "TR" ? "A BOM's Parts # papers count as units by these lines" : `The ${LINE_WORD[line]}' papers number their parts by this map`}>{live} line{live === 1 ? "" : "s"}{picked?.orders ? ` · ${picked.orders} plan order${picked.orders === 1 ? "" : "s"}` : ""}</span>}
        {view?.model && <Actions><Button size="sm" variant="primary" icon={Plus} onClick={() => open({ kind: "add" })} disabled={busy}>Add a line</Button></Actions>}
      </Bar>
      <section className="overflow-hidden rounded-lg border" aria-label={`Parts map${view?.model ? ` ${view.model}` : ""}`}>
        {error && <p role="alert" className="bg-bad-bg px-3 py-2 text-sm font-semibold text-bad-fg">{error}</p>}
        {done && <p role="status" className="bg-ok-bg px-3 py-2 text-sm font-semibold text-ok-fg">{done}</p>}
        {!view && !error && <p className="px-3 py-2 text-sm text-muted" role="status">Reading the parts maps…</p>}
        {view?.model && line==="TR" && !live && !busy && <ImportMap key={view.model} bom={view.model} saved={saved}/>}
        {view?.model && (
          <TableFrame density="own" enlarge={false} sheet={sheet}>
            <table className="erp-table grid-lines log-table w-full border-collapse">
              <thead>
                <tr><ColTh col="component" name="Component" /><ColTh col="partNo" name="Part #" /><ColTh col="name" name="Name" />{withDrawings && <ColTh col="drawings" name="Drawings" title="The drawings (parts) this line is, by name" />}<ColTh col="pcs" name="Pcs per unit" /><ColTh col="key" name="Key part" /><ColTh col="bent" name="Bent" /><ColTh col="confidence" name="Confidence" /><ColTh col="from" name="From" /><th><span className="sr-only">Actions</span></th></tr>
              </thead>
              <tbody>
                {view.rows.length === 0 && <EmptyRow span={span}><TableEmpty title="This map has no lines yet" hint={line === "TR" ? "Add its lines here, or paste the approved map above." : "Add its lines here."} /></EmptyRow>}
                {mapTreeOf(view.rows, sheet.rows).map((c) => {
                  const shut = closed.has(c.component);
                  const Chevron = shut ? ChevronRight : ChevronDown;
                  return (
                    <Fragment key={c.component}>
                      <tr className="trace-mo">
                        <th scope="rowgroup" className="text-left font-bold whitespace-nowrap">
                          <button type="button" className="inline-flex items-center gap-1 hover:underline" aria-expanded={!shut} onClick={() => flip(setClosed, c.component)} title={shut ? "Show its lines" : "Hide its lines"}>
                            <Chevron size={14} aria-hidden />{componentName(c.component)}<span className="text-xs text-muted font-normal">· {c.lines.length} line{c.lines.length === 1 ? "" : "s"}</span>
                          </button>
                        </th>
                        <td colSpan={span - 1} />
                      </tr>
                      {!shut && c.lines.map((l) => {
                        const isGroup = l.row.group.length > 0, unfolded = l.viaParts !== toggled.has(l.row.id);
                        return (
                          <Fragment key={l.row.id}>
                            {lineRow(l.row, isGroup ? { open: unfolded, count: l.parts.length, toggle: () => flip(setToggled, l.row.id) } : null)}
                            {(unfolded || !isGroup) && l.parts.map((p) => lineRow(p, null, l.row.id))}
                          </Fragment>
                        );
                      })}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </TableFrame>
        )}
      </section>
      {change && view?.model && <MapChangeModal line={line} model={view.model} parts={view.parts} change={change} onClose={() => setChange(null)} onSaved={saved} />}
      {historyOf && <HistoryModal title={historyOf.title} query={`table=TrackRow&id=${historyOf.id}`} onClose={() => setHistoryOf(null)} />}
    </div>
  );
}

/** The bar of a map shown inside another screen: one row of its own, the action at its end. */
function InlineBar({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={`${className ?? ""} flex flex-wrap items-center gap-2`}>{children}</div>;
}
function InlineActions({ children }: { children: React.ReactNode }) {
  return <span className="ms-auto">{children}</span>;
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
/** How a line's drawing names are typed and shown (the map's own separator). */
const DRAWING_SEP = " / ";
const namesOf = (v: string) => v.split("/").map((n) => n.trim()).filter(Boolean);

/** One change of a map line: the form (an edit's or a new line's fields, a void's reason), then the review (the MOs
 *  whose figures move), then Confirm. Nothing is written before Confirm; a review taken before another change is asked
 *  again. Also opened from the BoM map's part drawer (#536). */
export function MapChangeModal({ line, model, parts, change, onClose, onSaved }: { line: ProductLine; model: string; parts: readonly string[]; change: Change; onClose: () => void; onSaved: (what: string) => void }) {
  const first = change.kind === "add" ? { ...BLANK, ...change.initial } : fieldsOf(change.row);
  const [fields, setFields] = useState<MapLineFields>(first);
  const [drawings, setDrawings] = useState((first.libNames ?? []).join(DRAWING_SEP));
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
      onSaved(`${change.kind === "add" ? `${componentName(fields.component)} #${fields.partNo} added to ${model}` : `${what} ${k.done}`}: ${k.figures}.`);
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
                {choices.map((p) => <option key={p} value={p}>{componentName(p)}</option>)}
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
        {typing && line === "TR" && (
          <ModalSection title="Drawings" hint={`The drawings (parts) this line is, by name, separated by "${DRAWING_SEP.trim()}"; each drawing on one line of the map.`}>
            <Input compact type="text" maxLength={400} aria-label="Drawings" value={drawings} onChange={(e) => { setDrawings(e.target.value); set("libNames", namesOf(e.target.value)); }} />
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

