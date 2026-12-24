"use client";

import { useEffect, useState, useTransition } from "react";
import { Button, Checkbox, Dialog, Empty, Failed, Field, Loading, Notice, NumberInput, Select, TextInput } from "hadi-ui";
import { readPartsMap, reviewMapLine, saveMapLine } from "@/app/orders/partsMapActions";
import { MovedOrders } from "@/components/pages/records/ChangeForm";
import { useUnsaved } from "@/components/useUnsaved";
import { componentName } from "@/lib/domain/componentName";
import type { ProductLine } from "@/lib/domain/lines";
import type { MapRowView, PartsMapView } from "@/lib/server/partsMap";
import { missingPartOf } from "@/lib/tracking/logReview";
import type { MapLineFields, PartsMapChange } from "@/lib/tracking/partsMap";
import type { LogEntry } from "@/lib/tracking/recordingLog";

/** One change of a parts map's line: a new one (`initial`: what it starts from), or a line edited, voided or put back. */
export type MapChange = { kind: "add"; initial?: Partial<MapLineFields> } | { kind: "edit" | "void" | "restore"; row: MapRowView };
type Reviewed = Extract<Awaited<ReturnType<typeof reviewMapLine>>, { ok: true }>["data"];

export const mapLineWords = (r: { component: string; partNo: number | null; name: string }) => `${componentName(r.component)} #${r.partNo ?? "?"} ${r.name}`.trim();
const BLANK: MapLineFields = { component: "", partNo: null, name: "", pcs: 1, key: false, bent: false, libNames: [] };
const fieldsOf = (r: MapRowView): MapLineFields => ({ component: r.component, partNo: r.partNo, name: r.name, pcs: r.pcs, key: r.key, bent: r.bent, libNames: r.libNames });
/** How a line's drawing names are typed and shown (the map's own separator). */
const DRAWING_SEP = " / ";

/** One change of a map's line: what is typed, then every order whose figures move, then the save. A review taken before
 *  another change is asked again; nothing is written before the save. */
export function MapChangeDialog({ line, model, parts, change, onClose, onSaved }: { line: ProductLine; model: string; parts: readonly string[]; change: MapChange; onClose: () => void; onSaved: (what: string) => void }) {
  const [first] = useState(() => (change.kind === "add" ? { ...BLANK, ...change.initial } : fieldsOf(change.row)));
  const [fields, setFields] = useState(first), [drawings, setDrawings] = useState((first.libNames ?? []).join(DRAWING_SEP)), [reason, setReason] = useState("");
  const [review, setReview] = useState<Reviewed | null>(null), [error, setError] = useState(""), [busy, start] = useTransition();
  const typing = change.kind === "add" || change.kind === "edit", voiding = change.kind === "void";
  const dirty = (typing && JSON.stringify(fields) !== JSON.stringify(first)) || reason.trim() !== "";
  useUnsaved(dirty && "The line typed here");
  const what = change.kind === "add" ? "" : mapLineWords(change.row);
  const set = (part: Partial<MapLineFields>) => { setReview(null); setError(""); setFields((f) => ({ ...f, ...part })); };
  const input: PartsMapChange = change.kind === "add" ? { kind: "add", line, model, fields } : change.kind === "edit" ? { kind: "edit", line, id: change.row.id, fields } : { kind: change.kind, line, id: change.row.id };
  const need = typing ? (!fields.component ? "Pick its component" : !fields.partNo ? "Give its part number" : !fields.name.trim() ? "Give its name" : !fields.pcs ? "Give its pieces a unit" : "") : voiding && !reason.trim() ? "Say why first" : "";
  const go = () => start(async () => {
    setError("");
    if (!review) {
      const r = await reviewMapLine({ change: input }).catch(() => ({ ok: false as const, error: "What it changes could not be worked out: try again." }));
      if (r.ok) setReview(r.data); else setError(r.error);
      return;
    }
    const r = await saveMapLine({ change: input, at: review.at, reason }).catch(() => ({ ok: false as const, code: undefined, error: "Not saved: check your connection and try again." }));
    if (r.ok) return onSaved(change.kind === "add" ? `${componentName(fields.component)} #${fields.partNo} is on ${model}` : `${what}: ${{ edit: "saved", void: "voided", restore: "put back" }[change.kind]}`);
    setError(r.error);
    if (r.code === "stale") setReview(null);
  });
  const choices = fields.component && !parts.includes(fields.component) ? [fields.component, ...parts] : parts;
  return (
    <Dialog open wide title={change.kind === "add" ? `Add a line to ${model}` : `${{ edit: "Edit", void: "Void", restore: "Put back" }[change.kind]} ${what}`} dirty={dirty} onClose={() => { if (!busy) onClose(); }}
      actions={<><Button disabled={busy} onClick={onClose}>Cancel</Button>
        <Button variant={voiding && review ? "danger" : "main"} busy={busy} disabled={!!need} title={need || undefined} onClick={go}>{!review ? "See what it changes" : voiding ? "Void" : change.kind === "restore" ? "Put back" : "Save"}</Button></>}>
      <form className="new-change" onSubmit={(e) => { e.preventDefault(); if (!need && !busy) go(); }}>
        {typing && <>
          <div className="new-fix">
            <Field label="Component"><Select placeholder="Pick" value={fields.component} options={choices.map((p) => ({ value: p, label: componentName(p) }))} onChange={(e) => set({ component: e.target.value })} /></Field>
            <Field label="Part #" hint="Once a component on this map"><NumberInput min={1} step={1} value={fields.partNo} onChange={(v) => set({ partNo: v })} /></Field>
            <Field label="Name"><TextInput maxLength={120} value={fields.name} onChange={(e) => set({ name: e.target.value })} /></Field>
            <Field label="Pieces a unit"><NumberInput min={0} step="any" value={fields.pcs} onChange={(v) => set({ pcs: v })} /></Field>
          </div>
          <Checkbox label="Key part" hint="A unit is made of its key parts" checked={fields.key} onChange={(e) => set({ key: e.target.checked })} />
          <Checkbox label="Bent" hint="Its bending is its cutting" checked={fields.bent} onChange={(e) => set({ bent: e.target.checked })} />
          {line === "TR" && <Field label="Drawings" optional hint={`Their names with "${DRAWING_SEP.trim()}" between them; a drawing stands on one line of the map`}><TextInput maxLength={400} value={drawings} onChange={(e) => { setDrawings(e.target.value); set({ libNames: e.target.value.split("/").map((n) => n.trim()).filter(Boolean) }); }} /></Field>}
        </>}
        {change.kind !== "restore" && <Field label={voiding ? "Why is it voided?" : "Why?"} optional={!voiding}><TextInput maxLength={300} dir="auto" value={reason} placeholder={voiding ? "Not a part of this BoM, a line twice" : "What was wrong"} onChange={(e) => { setReason(e.target.value); if (voiding) setReview(null); }} /></Field>}
        {review && <Notice tone="info"><b>What it changes</b><MovedOrders moved={review.moved} /></Notice>}
        {error && <Notice tone="danger">{error}</Notice>}
        <button type="submit" hidden aria-hidden tabIndex={-1} />
      </form>
    </Dialog>
  );
}

/** A recorded row whose part its map does not have (#1257, #1289): the map's own form for a new line, filled with the
 *  number the paper wrote and the name other maps give it. Kept on the map, the papers after it are read by it. */
export function AddToMap({ row, onClose, onSaved }: { row: LogEntry; onClose: () => void; onSaved: (what: string) => void }) {
  const [view, setView] = useState<PartsMapView | null>(null), [error, setError] = useState(""), [attempt, again] = useState(0);
  const of = row.bom || row.fg || row.mo;
  useEffect(() => {
    let live = true;
    void readPartsMap({ line: row.line, model: row.bom || row.fg, counts: { mo: row.mo, fg: row.fg, component: row.part } }).catch(() => ({ ok: false as const, error: "Check your connection and try again." }))
      .then((r) => { if (!live) return; if (r.ok) setView(r.data); else setError(r.error); });
    return () => { live = false; };
  }, [row, of, attempt]);
  if (!view) return <Dialog open title={`Add to the parts map of ${of}`} onClose={onClose}>{error ? <Failed title="The parts map did not open" onRetry={() => { setError(""); again((n) => n + 1); }}>{error}</Failed> : <Loading />}</Dialog>;
  if (!of) return <Dialog open title="Add to the parts map" onClose={onClose}><Empty title="This row names no order, BoM or FG">Fix the row first, then its map is known.</Empty></Dialog>;
  if (!view.model) return <Dialog open title={`Add to the parts map of ${of}`} onClose={onClose}><Empty title={`${of} has no parts map`}>Its whole map comes in first: Setup, Parts maps.</Empty></Dialog>;
  const partNo = (row.review ?? []).map(missingPartOf).find((n) => n !== null) ?? null;
  // "7 Supporting rod angle ribs · 9 …": the name after its number
  const name = (row.partsName ?? "").split(" · ").find((x) => x.startsWith(`${partNo} `))?.slice(String(partNo).length + 1) ?? "";
  return <MapChangeDialog line={row.line} model={view.model} parts={view.parts} change={{ kind: "add", initial: { component: row.part, partNo, name } }} onClose={onClose} onSaved={onSaved} />;
}
