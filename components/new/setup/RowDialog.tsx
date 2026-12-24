"use client";

import { useState, useTransition } from "react";
import { Button, DateInput, Dialog, Field, Notice, Select, TextInput } from "hadi-next";
import { reviewLibraryRow, saveLibraryRow } from "@/app/admin/library/actions";
import { useUnsaved } from "@/components/useUnsaved";
import type { LibraryRowView, LibraryView } from "@/lib/server/planLibrary";
import { headOf, hintOf } from "./tableWords";

export type RowChange = { kind: "add" } | { kind: "edit" | "delete"; row: LibraryRowView };
type Reviewed = Extract<Awaited<ReturnType<typeof reviewLibraryRow>>, { ok: true }>["data"];

/** A row of a Setup table added, edited or deleted: what is typed, then each cell before and after, then the save. */
export function RowDialog({ view, change, name, onClose, onSaved }: { view: LibraryView; change: RowChange; /** What the row is called. */ name: string; onClose: () => void; onSaved: (what: string) => void }) {
  const [first] = useState(() => (change.kind === "add" ? view.columns.map((c) => (view.model && c.header === "BOM (model)" ? view.model : "")) : [...change.row.cells])), [cells, setCells] = useState(first);
  const [review, setReview] = useState<Reviewed | null>(null), [error, setError] = useState(""), [wrong, setWrong] = useState<Record<string, string>>({}), [busy, start] = useTransition();
  const dirty = JSON.stringify(cells) !== JSON.stringify(first), deleting = change.kind === "delete";
  useUnsaved(dirty && "The row typed here");
  const set = (i: number, v: string) => { setReview(null); setError(""); setWrong({}); setCells((c) => c.map((x, k) => (k === i ? v : x))); };
  const input = { table: view.table, key: change.kind === "add" ? null : change.row.key, version: change.kind === "add" ? null : change.row.version, cells: deleting ? null : cells };
  const missing = deleting ? undefined : view.columns.find((c, i) => c.required && !cells[i].trim());
  const need = missing ? `Fill ${headOf(missing.header)}` : change.kind === "edit" && !dirty ? "Nothing is changed yet" : "";
  const go = () => start(async () => {
    setError("");
    if (!review) {
      const r = await reviewLibraryRow(input).catch(() => ({ ok: false as const, error: "What it changes could not be worked out: try again.", fields: undefined }));
      if (r.ok) setReview(r.data); else { setError(r.error); setWrong(r.fields ?? {}); }
      return;
    }
    const r = await saveLibraryRow(input).catch(() => ({ ok: false as const, code: undefined, error: "Not saved: check your connection and try again." }));
    if (r.ok) return onSaved(`${name || "The row"}: ${r.data.saved.toLowerCase()}`);
    setError(r.error);
    if (r.code === "stale") setReview(null);
  });
  return (
    <Dialog open wide title={change.kind === "add" ? `Add to ${view.title}` : `${deleting ? "Delete" : "Edit"} ${name}`} dirty={dirty} onClose={() => { if (!busy) onClose(); }}
      actions={<><Button disabled={busy} onClick={onClose}>Cancel</Button><Button variant={deleting && review ? "danger" : "main"} busy={busy} disabled={!!need} title={need || undefined} onClick={go}>{!review ? "See what it changes" : deleting ? "Delete" : "Save"}</Button></>}>
      <form className="new-change" onSubmit={(e) => { e.preventDefault(); if (!need && !busy) go(); }}>
        {deleting && !review && <p>The row leaves the table; the history keeps it.</p>}
        {!deleting && <div className="new-fix">{view.columns.map((c, i) => {
          const locked = change.kind === "edit" && c.header === view.keyHeader, own = cells[i];
          return (
            <Field key={c.header} label={headOf(c.header)} hint={locked ? "Names the row: it stays" : hintOf(c)} optional={!c.required} error={wrong[c.header]}>
              {c.oneOf && !locked ? <Select placeholder={c.required ? "Pick" : undefined} value={own} options={[...(c.required ? [] : [{ value: "", label: "None" }]), ...[...c.oneOf, ...(own && !c.oneOf.includes(own) ? [own] : [])].map((o) => ({ value: o, label: o }))]} onChange={(e) => set(i, e.target.value)} />
                : c.kind === "date" ? <DateInput label={headOf(c.header)} value={own || null} onChange={(v) => set(i, v ?? "")} />
                : <TextInput dir="auto" maxLength={2000} readOnly={locked} inputMode={c.kind === "text" ? undefined : "decimal"} value={own} onChange={(e) => set(i, e.target.value)} />}
            </Field>
          );
        })}</div>}
        {review && <Notice tone={deleting ? "warning" : "info"}><b>{deleting ? "What leaves" : "What it changes"}</b>
          <ul className="new-moved">{review.changes.map((c) => <li key={c.header}><b>{headOf(c.header)}</b><span dir="auto">{deleting ? c.from || "empty" : change.kind === "add" ? c.to : `${c.from || "empty"} becomes ${c.to || "empty"}`}</span></li>)}</ul></Notice>}
        {error && <Notice tone="danger">{error}</Notice>}
        <button type="submit" hidden aria-hidden tabIndex={-1} />
      </form>
    </Dialog>
  );
}
