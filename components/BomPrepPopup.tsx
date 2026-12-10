"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { PencilRuler } from "lucide-react";
import { Modal, ModalSection } from "@/components/Modal";
import { DateInput, Input } from "@/components/primitives";
import { TableFrame } from "@/components/DataTable";
import { bomPrepHistoryAction, setBomPrepAction } from "@/app/tracker/prepActions";
import { BOM_PREP_STATES, BOM_PREP_TAG, BOM_PREP_WORDS, NOTE_MAX, prepStepWords, type BomPrepEventView, type BomPrepMark, type BomPrepState } from "@/lib/domain/bomPrep";
import { factoryDayISO } from "@/lib/domain/dates";
import { formatDate, formatDateTime } from "@/lib/domain/format";
import { LINE_LABEL, type ProductLine } from "@/lib/domain/lines";
import { linePermKey, permDef } from "@/lib/domain/permissions";

// The drawing & nesting mark beside a BOM (lib/domain/bomPrep.ts): a tag in
// the colour of what is ready — amber the drawing, green the drawing and the
// nesting — and, on a click, the BOM's popup: what is ready now, a new mark
// for whoever holds the line's key, and every mark before it.

const PILL: Record<BomPrepState, string> = { none: "pill-muted", drawing: "pill-warn", nesting: "pill-ok" };

/** The tag's words for a reader: "Drawing ready since 3 Nov". */
export function prepTitle(bom: string, mark: BomPrepMark | null | undefined): string {
  return mark ? `${bom}: ${BOM_PREP_WORDS[mark.state]} since ${formatDate(mark.dateISO)}${mark.by ? ` · marked by ${mark.by}` : ""} — click for its history` : `${bom}: drawing & nesting not marked — click to mark it or read its history`;
}

/** The tag beside a BOM. With no mark it shows only to whoever may mark one
 *  (`canMark`), as a faint ruler; `readOnly` opens the history alone. */
export function BomPrepTag({ line, bom, mark, canMark = false, readOnly = false }: {
  line: ProductLine; bom: string; mark: BomPrepMark | null | undefined; canMark?: boolean; readOnly?: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (!mark && (readOnly || !canMark)) return null;
  // a click inside the popup (a portal: React bubbles its events up here)
  // never reaches a row that toggles on a click
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();
  return (
    <span className="inline-flex" onClick={stop} onContextMenu={stop}>
      <button
        type="button"
        className={mark ? `pill ${PILL[mark.state]} cursor-pointer hover:ring-2 hover:ring-brand/60 transition-shadow print-as-text` : "no-print inline-flex min-h-6 min-w-6 items-center justify-center rounded px-0.5 py-0.5 text-muted hover:bg-brand-light/40"}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        aria-label={prepTitle(bom, mark)}
        title={prepTitle(bom, mark)}
      >
        <PencilRuler size={mark ? 10 : 14} aria-hidden />{mark && BOM_PREP_TAG[mark.state]}
      </button>
      {open && <BomPrepModal line={line} bom={bom} readOnly={readOnly} onClose={() => setOpen(false)} />}
    </span>
  );
}

/** The BOM's popup: its state now, a new mark, its history. The sheet reads
 *  its marks again on close when a mark was made. */
export function BomPrepModal({ line, bom, readOnly = false, onClose }: { line: ProductLine; bom: string; readOnly?: boolean; onClose: () => void }) {
  const router = useRouter();
  const [data, setData] = useState<{ history: BomPrepEventView[]; canMark: boolean } | null>(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const todayISO = factoryDayISO(new Date());
  const [state, setState] = useState<BomPrepState | "">("");
  const [dateISO, setDateISO] = useState(todayISO);
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const changed = useRef(false);

  useEffect(() => {
    let live = true;
    bomPrepHistoryAction(line, bom).then((r) => {
      if (!live) return;
      if (r.ok) { setData({ history: r.history, canMark: r.canMark }); setError(""); } else setError(r.error);
    }).catch(() => live && setError("Could not read the BOM's drawing & nesting — try again."));
    return () => { live = false; };
  }, [line, bom, tick]);

  const current = data?.history[0] ?? null;
  const now: BomPrepState = current?.state ?? "none";
  const canMark = !readOnly && !!data?.canMark;
  // the same state again only corrects its day
  const same = state === now;
  const unchanged = state === "" || (same && (now === "none" || current?.dateISO === dateISO));

  const close = () => { onClose(); if (changed.current) router.refresh(); };
  const save = () => {
    if (state === "") return;
    setMsg(null);
    start(async () => {
      const r = await setBomPrepAction({ line, bom, state, dateISO, note: note.trim() || null }).catch(() => ({ ok: false as const, error: "Could not save — try again." }));
      if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
      changed.current = true;
      setMsg({ ok: true, text: `Marked: ${prepStepWords(now, r.mark.state)}.` });
      setState("");
      setNote("");
      setDateISO(todayISO);
      setTick((t) => t + 1);
    });
  };

  return (
    <Modal
      icon={PencilRuler}
      title={<>Drawing &amp; nesting — <span className="ltr">{bom}</span></>}
      sub={`${LINE_LABEL[line]} · one mark for every MO of the BOM`}
      onClose={close}
      busy={pending}
      width="max-w-2xl"
      focusField={false}
    >
      {error ? <p className="text-bad-fg font-bold" role="alert">{error}</p> : !data ? <p className="text-muted" role="status">Reading the BOM&apos;s marks…</p> : (
        <div className="space-y-4">
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <span className={`pill ${PILL[now]}`}><PencilRuler size={10} aria-hidden />{BOM_PREP_WORDS[now]}</span>
            {current && current.state !== "none" && <span className="text-muted">ready on {formatDate(current.dateISO)}{current.by ? ` · marked by ${current.by}` : ""}</span>}
          </p>

          {canMark && (
            <ModalSection title="Mark it" hint="Nesting is marked with its drawing; a step back is a mark too — every mark is kept below.">
              <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (!unchanged) save(); }}>
                <div role="radiogroup" aria-label="What is ready" className="flex flex-wrap gap-2">
                  {BOM_PREP_STATES.map((s) => (
                    <button
                      key={s}
                      type="button"
                      role="radio"
                      aria-checked={state === s}
                      onClick={() => { setState(s); setMsg(null); }}
                      disabled={pending}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-bold transition-colors hover:border-brand ${state === s ? "border-brand bg-brand-light ring-1 ring-brand" : "bg-surface"}`}
                    >
                      <span className={`pill ${PILL[s]}`}>{BOM_PREP_TAG[s]}</span>{BOM_PREP_WORDS[s]}{s === now && <span className="text-xs font-normal text-muted">(now)</span>}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-end gap-3">
                  <label className="flex flex-col gap-1 text-xs font-semibold">
                    Ready on
                    <DateInput compact value={dateISO} max={todayISO} onChange={(e) => setDateISO(e.target.value)} disabled={pending || state === "none"} required />
                  </label>
                  <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs font-semibold">
                    Note (optional)
                    <Input compact className="w-full" value={note} maxLength={NOTE_MAX} onChange={(e) => setNote(e.target.value)} disabled={pending} placeholder="e.g. revision B, nesting for 3 mm only" />
                  </label>
                </div>
                {state !== "" && same && now !== "none" && <p className="text-xs text-muted">Already “{BOM_PREP_WORDS[now]}” — saving it again corrects the day it was ready.</p>}
                <div className="flex flex-wrap items-center justify-end gap-3">
                  {msg && <span role="status" className={`me-auto text-sm font-bold ${msg.ok ? "text-ok-fg" : "text-bad-fg"}`}>{msg.text}</span>}
                  <button type="submit" className="btn btn-sm btn-primary" disabled={pending || unchanged}>{pending ? "Saving…" : "Save"}</button>
                </div>
              </form>
            </ModalSection>
          )}
          {!canMark && !readOnly && <p className="text-xs text-muted">Marking needs “{permDef(linePermKey(line, "prep"))?.label ?? "Drawing & nesting — mark"}”.</p>}
          {!canMark && msg && <p role="status" className={`text-sm font-bold ${msg.ok ? "text-ok-fg" : "text-bad-fg"}`}>{msg.text}</p>}

          <ModalSection title="History" hint={data.history.length ? `${data.history.length} mark${data.history.length === 1 ? "" : "s"}, the newest first` : undefined}>
            {data.history.length === 0 ? <p className="text-sm text-muted">Not marked yet.</p> : (
              <TableFrame density="own" enlarge={false}>
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="text-left text-xs text-muted">
                      <th className="p-1.5" scope="col">Ready on</th>
                      <th className="p-1.5" scope="col">Marked</th>
                      <th className="p-1.5" scope="col">By</th>
                      <th className="p-1.5" scope="col">When</th>
                      <th className="p-1.5" scope="col">Note</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.history.map((h, i) => {
                      const before = data.history[i + 1]?.state ?? "none";
                      return (
                        <tr key={h.id} className="border-t border-border">
                          <td className="p-1.5 whitespace-nowrap tabnum">{h.state === "none" ? <span className="text-muted">—</span> : formatDate(h.dateISO)}</td>
                          <td className="p-1.5"><span className={`pill ${PILL[h.state]}`} title={prepStepWords(before, h.state)}>{BOM_PREP_WORDS[h.state]}</span></td>
                          <td className="p-1.5 whitespace-nowrap">{h.by ?? <span className="text-muted">—</span>}</td>
                          <td className="p-1.5 whitespace-nowrap text-xs text-muted tabnum">{formatDateTime(h.atISO)}</td>
                          <td className="p-1.5 text-xs">{h.note ?? <span className="text-muted">—</span>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableFrame>
            )}
          </ModalSection>
        </div>
      )}
    </Modal>
  );
}
