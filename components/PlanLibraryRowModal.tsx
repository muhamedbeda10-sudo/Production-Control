"use client";

import { useId, useState, useTransition, type FormEvent } from "react";
import { BookOpen, Pencil, Plus, Trash2 } from "lucide-react";
import { Button, FormError, Input, Select } from "@/components/primitives";
import { TableFrame } from "@/components/DataTable";
import { Modal, ModalActions, ModalSection } from "@/components/Modal";
import { useLeaveGuard } from "@/components/useUnsaved";
import { reviewLibraryRow, saveLibraryRow } from "@/app/admin/library/actions";
import { libTable } from "@/lib/domain/planLibrary";
import type { LibraryReview, LibraryRowView, LibraryView } from "@/lib/server/planLibrary";

// Admin › Planning library's row change (ADR 0043, #418; the factory's settings too, ADR 0083), loaded only when a row
// is changed (components/PlanLibrary.tsx).

export type RowChange = { kind: "add" } | { kind: "edit" | "delete"; row: LibraryRowView };

const VERB = { add: "Add a row to", edit: "Change", delete: "Delete" } as const;

/** One change of a row: the form (every cell as the file writes it), the review (each cell old -> new and any
 *  warning), then Confirm. Nothing is written before Confirm; an edit after the review asks for it again. */
export function RowModal({ view, change, onClose, onSaved }: { view: LibraryView; change: RowChange; onClose: () => void; onSaved: (what: string) => void }) {
  const keyAt = view.keyHeader ? view.columns.findIndex((c) => c.header === view.keyHeader) : -1;
  const start0 = change.kind === "add"
    ? libTable(view.table)!.columns.map((c) => (view.model && c.field === "modelId" ? view.model : ""))
    : change.row.cells;
  const [cells, setCells] = useState<string[]>(start0);
  const [review, setReview] = useState<LibraryReview | null>(null);
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const formId = useId();
  const typed = change.kind !== "delete" && cells.some((v, i) => v !== start0[i]);
  const { guard, dialog: leaveDialog } = useLeaveGuard(typed && "The cells typed here");
  const input = {
    table: view.table,
    key: change.kind === "add" ? null : change.row.key,
    version: change.kind === "add" ? null : change.row.version,
    cells: change.kind === "delete" ? null : cells,
  };
  const name = change.kind === "add" ? "" : keyAt >= 0 ? change.row.cells[keyAt] : `row ${change.row.key}`;
  const set = (i: number, v: string) => { setReview(null); setCells((c) => c.map((x, j) => (j === i ? v : x))); };

  const submit = (e: FormEvent) => { e.preventDefault(); if (review) save(); else check(); };
  const check = () => start(async () => {
    setError(""); setFields({});
    const r = await reviewLibraryRow(input).catch(() => ({ ok: false as const, error: "The review could not be made: try again.", fields: undefined }));
    if (r.ok) setReview(r.data); else { setError(r.error); setFields(r.fields ?? {}); }
  });
  const save = () => start(async () => {
    setError("");
    const r = await saveLibraryRow(input).catch(() => ({ ok: false as const, error: "Not saved: check your connection and try again.", code: undefined }));
    if (r.ok) { onSaved(`${name || "The row"}: ${r.data.saved.toLowerCase()}`); return; }
    setError(r.error);
    if (r.code === "stale") setReview(null);
  });

  return (
    <Modal title={`${VERB[change.kind]} ${change.kind === "add" ? view.title : name}`} sub={view.title} icon={change.kind === "add" ? Plus : change.kind === "edit" ? Pencil : Trash2}
      tone={change.kind === "delete" ? "danger" : "brand"} busy={pending} onClose={() => guard(onClose)} width="max-w-3xl">
      {leaveDialog}
      <form id={formId} onSubmit={submit}>
        {change.kind !== "delete" && (
          <ModalSection title="The row" hint={view.file ? "As the planner's file writes it: numbers with a dot, blank for none." : "Numbers with a dot, blank for none."}>
            <div className="fix-grid">
              {view.columns.map((c, i) => { const locked = change.kind === "edit" && i === keyAt; return (
                <label key={c.header}>
                  {c.header}{c.required ? " *" : ""}
                  {c.oneOf && !locked ? (
                    <Select compact value={cells[i]} required={c.required} aria-invalid={fields[c.header] ? true : undefined} onChange={(e) => set(i, e.target.value)}>
                      <option value="">{c.required ? "Pick one" : "None"}</option>
                      {c.oneOf.map((o) => <option key={o} value={o}>{o}</option>)}
                      {cells[i] && !c.oneOf.includes(cells[i]) && <option value={cells[i]}>{cells[i]}</option>}
                    </Select>
                  ) : (
                    <Input compact type="text" value={cells[i]} required={c.required} maxLength={2000}
                      inputMode={c.kind === "text" ? undefined : "decimal"}
                      readOnly={locked}
                      aria-invalid={fields[c.header] ? true : undefined}
                      onChange={(e) => set(i, e.target.value)} />
                  )}
                  {fields[c.header] && <span className="text-xs text-bad-fg">{fields[c.header]}</span>}
                </label>
              ); })}
            </div>
          </ModalSection>
        )}
        {review && (
          <ModalSection title="What changes" hint="Kept in Change history with your name once confirmed.">
            <TableFrame density="own" enlarge={false}><table className="w-full text-center text-sm">
              <thead><tr><th scope="col" className="px-2">Column</th><th scope="col" className="px-2">Was</th><th scope="col" className="px-2">Becomes</th></tr></thead>
              <tbody>
                {review.changes.map((c) => (
                  <tr key={c.header} className="border-t border-border/40">
                    <td className="px-2 py-1 font-semibold">{c.header}</td>
                    <td className="px-2 py-1 text-muted">{c.from || "—"}</td>
                    <td className="px-2 py-1">{c.to || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table></TableFrame>
            {review.warnings.map((w) => <p key={w} className="text-sm text-warn-fg mt-2" role="note">{w}</p>)}
          </ModalSection>
        )}
        <FormError error={error} />
        <ModalActions start={<span className="text-xs text-muted inline-flex items-center gap-1"><BookOpen size={12} aria-hidden />{view.file ?? "Read by the engine"}</span>}>
          <Button variant="ghost" onClick={() => guard(onClose)} disabled={pending}>Cancel</Button>
          <Button type="submit" variant={change.kind === "delete" && review ? "danger-solid" : "primary"} busy={pending}>
            {review ? (change.kind === "delete" ? "Confirm delete" : "Confirm") : "Review"}
          </Button>
        </ModalActions>
      </form>
    </Modal>
  );
}
