"use client";

import { useEffect, useState, useTransition } from "react";
import { Download, History, Minus, Pencil, Plus, Search } from "lucide-react";
import { SearchBox } from "@/components/FilterControls";
import { Modal } from "@/components/Modal";
import { Badge, type BadgeTone } from "@/components/Badge";
import { EmptyState } from "@/components/primitives";
import { ErrorState, TableFrame } from "@/components/DataTable";
import { formatDateTime, formatNumber } from "@/lib/domain/format";
import { MATERIAL_ACTION_LABEL, type MaterialRevisionAction } from "@/lib/domain/materialHistory";
import { LINE_LABEL, MATERIAL_LINE } from "@/lib/domain/lines";
import type { MaterialImportView, MaterialRevisionView } from "@/lib/server/materialHistory";
import { materialChangesAction, materialImportsAction } from "@/app/material/actions";

// MATERIAL's History: every sheet uploaded — who, when, the file itself to
// download again — and, line by line, what each upload changed: a figure's
// value before and after, a line added or removed. Read by anyone who sees
// the tab; nothing in it can be changed.

const ACTION_TONE: Record<MaterialRevisionAction, BadgeTone> = { add: "success", update: "warning", remove: "danger" };
const ACTION_ICON: Record<MaterialRevisionAction, React.ReactNode> = { add: <Plus size={11} />, update: <Pencil size={11} />, remove: <Minus size={11} /> };

/** Which changes the list shows: every upload's, one upload's, or a search across them. */
type Scope = { kind: "all" } | { kind: "import"; id: number } | { kind: "search"; q: string };

export function MaterialHistoryButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button" className="btn btn-sm btn-secondary whitespace-nowrap" onClick={() => setOpen(true)}
        title="Every sheet uploaded — who uploaded it, when, what it changed — and the earlier sheets to download"
      >
        <History size={14} aria-hidden />History
      </button>
      {open && <MaterialHistoryModal onClose={() => setOpen(false)} />}
    </>
  );
}

function MaterialHistoryModal({ onClose }: { onClose: () => void }) {
  const [imports, setImports] = useState<MaterialImportView[] | null>(null);
  const [changes, setChanges] = useState<{ rows: MaterialRevisionView[]; more: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scope, setScope] = useState<Scope>({ kind: "all" });
  const [q, setQ] = useState("");
  const [pending, startTransition] = useTransition();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    void materialImportsAction().then((r) => {
      if (!live) return;
      if (r.ok) setImports(r.imports); else setError(r.error);
    });
    return () => { live = false; };
  }, [attempt]);

  useEffect(() => {
    let live = true;
    startTransition(async () => {
      const r = await materialChangesAction(scope.kind === "import" ? { importId: scope.id } : scope.kind === "search" ? { q: scope.q } : {});
      if (!live) return;
      if (r.ok) { setChanges({ rows: r.rows, more: r.more }); setError(null); } else setError(r.error);
    });
    return () => { live = false; };
  }, [scope, attempt]);

  const picked = scope.kind === "import" ? imports?.find((i) => i.id === scope.id) : undefined;
  // the list follows the box once typing pauses; an empty box shows every change again
  const search = (v: string) => {
    setQ(v);
    const needle = v.trim();
    setScope(needle ? { kind: "search", q: needle } : { kind: "all" });
  };
  const changesTitle = scope.kind === "import"
    ? `Changes of the upload of ${picked ? formatDateTime(picked.at) : "…"}`
    : scope.kind === "search" ? `Changes matching “${scope.q}”` : "Every change, newest first";

  return (
    <Modal icon={History} tone="material"
      title="Material history"
      sub={`${LINE_LABEL[MATERIAL_LINE]} · every upload that changed a figure, its sheet as it came, and the lines it changed`}
      onClose={onClose} width="max-w-5xl" focusField={false}
    >
      {error ? (
        <ErrorState title="The history could not load" detail={error} onRetry={() => { setError(null); setAttempt((n) => n + 1); }} />
      ) : (
        <div className="space-y-4">
          <section aria-label="Uploads">
            <h3 className="text-sm font-bold mb-1.5">Uploads</h3>
            {imports === null ? (
              <p className="text-sm text-muted" role="status">Loading the uploads…</p>
            ) : imports.length === 0 ? (
              <EmptyState compact icon={History} title="No upload kept yet" hint="An upload that changes a figure on the table is kept here with its sheet, who uploaded it and what it changed. One that changes nothing is not kept." />
            ) : (
              <TableFrame className="border rounded-[10px] overflow-auto max-h-64">
                <table className="erp-table w-full border-collapse text-sm">
                  <thead className="sticky top-0 bg-surface-2">
                    <tr className="text-left">
                      <th className="p-2">When</th>
                      <th className="p-2">By</th>
                      <th className="p-2">File</th>
                      <th className="p-2 text-right" title="Lines the upload added">New</th>
                      <th className="p-2 text-right" title="Lines whose figures the upload changed">Changed</th>
                      <th className="p-2 text-right" title="Lines the upload removed (Upload and remove the rows no longer in the file)">Removed</th>
                      <th className="p-2"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {imports.map((i) => {
                      const on = scope.kind === "import" && scope.id === i.id;
                      return (
                        <tr key={i.id} className={`border-t ${on ? "bg-brand-light/40" : ""}`}>
                          <td className="p-2 whitespace-nowrap ltr tabnum">{formatDateTime(i.at)}</td>
                          <td className="p-2 whitespace-nowrap font-semibold">{i.by}</td>
                          <td className="p-2 max-w-[16rem] truncate ltr" title={`${i.fileName}${i.sheet ? ` — sheet “${i.sheet}”` : ""}`}>{i.fileName}</td>
                          <td className="p-2 text-right tabnum">{formatNumber(i.added)}</td>
                          <td className="p-2 text-right tabnum">{formatNumber(i.updated)}</td>
                          <td className="p-2 text-right tabnum">{i.prune ? formatNumber(i.removed) : <span className="text-muted" title="Uploaded without removing the rows no longer in the file">—</span>}</td>
                          <td className="p-2">
                            <span className="inline-flex gap-1.5 justify-end w-full">
                              <button
                                type="button" className="btn btn-sm btn-secondary whitespace-nowrap" aria-pressed={on}
                                onClick={() => setScope(on ? { kind: "all" } : { kind: "import", id: i.id })}
                                title={on ? "Show every upload's changes again" : "Show what this upload changed"}
                              >
                                {on ? "All changes" : `Changes (${formatNumber(i.changes)})`}
                              </button>
                              <a className="btn btn-sm btn-secondary" href={`/material/history/${i.id}`} download title={`Download the sheet as it was uploaded: ${i.fileName}`} aria-label={`Download ${i.fileName}`}>
                                <Download size={13} aria-hidden />
                              </a>
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableFrame>
            )}
          </section>

          <section aria-label="Changes">
            <div className="flex flex-wrap items-center gap-2 mb-1.5">
              <h3 className="text-sm font-bold me-auto">{changesTitle}</h3>
              <SearchBox value={q} onChange={search} settle placeholder="MO, BOM, part, material, who…" />
            </div>
            {changes === null ? (
              <p className="text-sm text-muted" role="status">Loading the changes…</p>
            ) : changes.rows.length === 0 ? (
              <EmptyState
                compact icon={Search}
                title={scope.kind === "search" ? "No change matches" : scope.kind === "import" ? "This upload changed nothing" : "No change kept yet"}
                hint={scope.kind === "import" ? "Every line it read was already on the table as the sheet wrote it." : undefined}
              />
            ) : (
              <ul className={`border rounded-[10px] divide-y max-h-[50vh] overflow-y-auto text-sm ${pending ? "opacity-60" : ""}`}>
                {changes.rows.map((r) => <ChangeItem key={r.id} r={r} />)}
                {changes.more && <li className="p-2 text-xs text-muted">Only the newest {formatNumber(changes.rows.length)} are shown — search an MO or a BOM, or pick one upload, to see the rest.</li>}
              </ul>
            )}
          </section>
        </div>
      )}
    </Modal>
  );
}

function ChangeItem({ r }: { r: MaterialRevisionView }) {
  return (
    <li className="p-2">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="ltr tabnum text-muted whitespace-nowrap">{formatDateTime(r.at)}</span>
        <Badge tone={ACTION_TONE[r.action]} icon={ACTION_ICON[r.action]}>{MATERIAL_ACTION_LABEL[r.action]}</Badge>
        <span className="font-semibold">{r.by}</span>
        <span className="ltr text-xs break-all">{r.label}</span>
      </div>
      {r.changes.length > 0 && (
        <ul className="mt-1 ms-1 flex flex-wrap gap-x-4 gap-y-0.5">
          {r.changes.map((c) => (
            <li key={c.field}>
              <span className="text-muted">{c.label}:</span>{" "}
              <span className="ltr tabnum line-through text-bad-fg">{c.from}</span>{" "}
              <span aria-hidden className="text-muted">→</span><span className="sr-only">changed to</span>{" "}
              <span className="ltr tabnum font-semibold text-ok-fg">{c.to}</span>
            </li>
          ))}
        </ul>
      )}
      {r.figures.length > 0 && (
        <ul className="mt-1 ms-1 flex flex-wrap gap-x-4 gap-y-0.5 text-xs">
          {r.figures.map((f) => <li key={f.label}><span className="text-muted">{f.label}:</span> <span className="ltr tabnum font-semibold">{f.value}</span></li>)}
        </ul>
      )}
    </li>
  );
}
