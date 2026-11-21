"use client";

import { Fragment, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Camera, CheckCircle2, Loader2, Plus, Trash2, TriangleAlert } from "lucide-react";
import { Modal, ModalActions, ModalSection } from "@/components/Modal";
import { ITEMS, ITEM_NAME, deptLabel, type Dept } from "@/lib/domain/constants";
import { PHOTO_MAX_IMAGES, photoRowIssue, type PhotoOrder, type PhotoRow } from "@/lib/domain/photoOutput";
import { usdText } from "@/lib/domain/ai";
import { savePhotoOutput, type PhotoSaveResult } from "@/app/tracker/photoActions";
import type { Ahead } from "@/lib/domain/groupSpread";

// The Plan Tracker's "Read a photo": a department's production sheet
// photographed (or picked from the gallery), read by the AI (Opus) into rows,
// shown here to check — every field can be changed: the day and shift the
// pieces count on, the department, the order, the component, the pieces —
// and recorded only on Save, row by row through the Floor's own write
// (app/tracker/photoActions.ts). Nothing is recorded by the read itself.

/** The longest side a photo is shrunk to before it is sent — sharp enough for handwriting. */
const MAX_SIDE = 2000;

interface ReadAnswer {
  rows: PhotoRow[];
  orders: PhotoOrder[];
  depts: Dept[];
  note: string;
  sheetDate: string | null;
  slot: { dayISO: string; shift: string };
  todayISO: string;
  costUsd: number;
  truncated: boolean;
}

/** A row as the popup edits it: the read's row with its own day and shift. */
interface EditRow extends PhotoRow {
  dayISO: string;
  shift: string;
  saved?: boolean;
  error?: string;
  outOfOrder?: Ahead[];
  confirmAhead?: boolean;
}

const SHIFT_OPTS = [{ value: "S9", label: "☀ Day (S9)" }, { value: "S11", label: "☾ Night (S11)" }];

/** A photo as JPEG base64, its longest side at most MAX_SIDE. */
async function shrink(file: File): Promise<{ mediaType: "image/jpeg"; data: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`${file.name} is not a photo the browser can open.`));
      el.src = url;
    });
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("The browser could not prepare the photo.");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL("image/jpeg", 0.88).split(",")[1] ?? "";
    return { mediaType: "image/jpeg", data };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function PhotoOutputReader({ depts }: { depts: Dept[] }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<ReadAnswer | null>(null);
  const [rows, setRows] = useState<EditRow[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, startSave] = useTransition();
  const [nextKey, setNextKey] = useState(0);
  // the "apply to all" bar's own picks
  const [allDay, setAllDay] = useState("");
  const [allShift, setAllShift] = useState("");
  const [allDept, setAllDept] = useState("");

  const orders = useMemo(() => answer?.orders ?? [], [answer]);
  const moOptions = useMemo(() => orders.map((o) => ({ value: o.mo, label: `${o.mo} · ${o.bom}${o.onHold ? " (on hold)" : ""}` })), [orders]);
  const issueOf = (r: EditRow) => photoRowIssue(r, orders, depts);
  const open = !!answer || reading || !!readError;

  async function pick(files: FileList | null) {
    if (!files || files.length === 0) return;
    const list = Array.from(files).slice(0, PHOTO_MAX_IMAGES);
    setReadError(null);
    setMsg(null);
    setAnswer(null);
    setRows([]);
    setReading(true);
    previews.forEach((u) => URL.revokeObjectURL(u));
    setPreviews(list.map((f) => URL.createObjectURL(f)));
    try {
      const images = await Promise.all(list.map(shrink));
      const res = await fetch("/api/ai/read-output", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ images }) });
      const body = (await res.json().catch(() => ({}))) as Partial<ReadAnswer> & { error?: string };
      if (!res.ok || !body.rows) throw new Error(body.error || "The photo could not be read — try again.");
      const a = body as ReadAnswer;
      // the sheet's own date when it shows one, else the day being recorded now
      const dayISO = a.sheetDate ?? a.slot.dayISO;
      const shift = a.sheetDate && a.sheetDate !== a.slot.dayISO ? "S9" : a.slot.shift;
      setAnswer(a);
      setAllDay(dayISO);
      setAllShift(shift);
      setAllDept("");
      setRows(a.rows.map((r) => ({ ...r, dayISO, shift })));
      setNextKey(a.rows.length);
    } catch (e) {
      setReadError(e instanceof Error ? e.message : String(e));
    } finally {
      setReading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function close() {
    if (saving || reading) return;
    previews.forEach((u) => URL.revokeObjectURL(u));
    setPreviews([]);
    setAnswer(null);
    setRows([]);
    setReadError(null);
    setMsg(null);
  }

  const edit = (key: string, patch: Partial<EditRow>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch, error: undefined, outOfOrder: patch.confirmAhead !== undefined ? r.outOfOrder : undefined } : r)));
  const remove = (key: string) => setRows((rs) => rs.filter((r) => r.key !== key));
  const addRow = () => {
    setRows((rs) => [...rs, { key: `n${nextKey}`, mo: "", bom: "", item: "", dept: (allDept as Dept) || (depts.length === 1 ? depts[0] : ""), qty: 0, text: "", unsure: false, issue: null, dayISO: allDay, shift: allShift }]);
    setNextKey((k) => k + 1);
  };
  /** One of the bar's picks set on every row not saved yet — the department only where none was read, unless `all`. */
  const applyAll = (patch: Partial<EditRow>, onlyEmptyDept = false) =>
    setRows((rs) => rs.map((r) => (r.saved ? r : onlyEmptyDept && r.dept ? r : { ...r, ...patch, error: undefined })));

  const pendingRows = rows.filter((r) => !r.saved);
  // a row refused for running ahead of its BOM's fill order waits for its tick
  const ready = pendingRows.filter((r) => !issueOf(r) && r.dayISO && r.shift && !(r.outOfOrder?.length && !r.confirmAhead));
  const blocked = pendingRows.length - ready.length;

  function save() {
    setMsg(null);
    startSave(async () => {
      const res = await savePhotoOutput(ready.map((r) => ({ key: r.key, mo: r.mo, item: r.item, dept: r.dept, qty: r.qty, dayISO: r.dayISO, shift: r.shift, outOfOrder: !!r.confirmAhead })));
      if (res.error && res.results.length === 0) { setMsg({ ok: false, text: res.error }); return; }
      const byKey = new Map<string, PhotoSaveResult>(res.results.map((x) => [x.key, x]));
      setRows((rs) => rs.map((r) => {
        const x = byKey.get(r.key);
        if (!x) return r;
        return x.ok ? { ...r, saved: true, error: undefined, outOfOrder: undefined } : { ...r, error: x.error, outOfOrder: x.outOfOrder };
      }));
      const okN = res.results.filter((x) => x.ok).length;
      const badN = res.results.length - okN;
      setMsg({ ok: badN === 0, text: badN === 0 ? `${okN} row${okN === 1 ? "" : "s"} recorded on the Daily log.` : `${okN} recorded, ${badN} not — each says why below. Fix them and save again.` });
      if (okN > 0) router.refresh();
    });
  }

  return (
    <>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => void pick(e.target.files)}
        aria-hidden
        tabIndex={-1}
      />
      <button
        type="button"
        className="btn btn-secondary btn-sm whitespace-nowrap"
        onClick={() => fileRef.current?.click()}
        disabled={reading}
        title="Photograph a department's production sheet — the AI (Opus) reads it, you check and correct every row, then save"
      >
        {reading ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Camera size={14} aria-hidden />}
        <span className="max-sm:sr-only">Read a photo</span>
      </button>

      {open && (
        <Modal
          title="Production from a photo"
          sub={reading ? "The AI (Opus) is reading the sheet…" : "Check every row — change anything read wrong — then save. Nothing is recorded until you save."}
          icon={Camera}
          tone="ai"
          width="max-w-6xl"
          busy={saving || reading}
          focusField={false}
          onClose={close}
        >
          {previews.length > 0 && (
            <div className="mb-3 flex gap-2 overflow-x-auto">
              {previews.map((u, i) => (
                // eslint-disable-next-line @next/next/no-img-element
                <a key={u} href={u} target="_blank" rel="noreferrer" title="Open the photo full size"><img src={u} alt={`Photo ${i + 1}`} className="h-28 w-auto rounded border object-contain bg-surface-2" /></a>
              ))}
            </div>
          )}

          {reading && <p className="flex items-center gap-2 text-sm text-muted"><Loader2 size={16} className="animate-spin" aria-hidden /> Reading — this takes up to a minute…</p>}
          {readError && <p role="alert" className="text-sm font-semibold text-bad-fg">{readError}</p>}

          {answer && (
            <>
              {(answer.note || answer.truncated) && (
                <p className="mb-2 text-sm text-muted">
                  {answer.note}
                  {answer.truncated && " The sheet was too long to read at once — the last lines may be missing; add them below or read the rest on a second photo."}
                </p>
              )}

              <ModalSection title="Apply to every row" hint="The day and shift the pieces count on, and the department when the sheet does not say it. Each row can still be changed on its own.">
                <div className="flex flex-wrap items-end gap-2 text-sm">
                  <label className="flex flex-col gap-0.5">
                    <span className="text-xs text-muted">Day</span>
                    <span className="flex gap-1">
                      <input type="date" className="ctl" value={allDay} max={answer.todayISO} onChange={(e) => setAllDay(e.target.value)} />
                      <button type="button" className="btn btn-secondary btn-sm" disabled={!allDay} onClick={() => applyAll({ dayISO: allDay })}>Apply</button>
                    </span>
                  </label>
                  <label className="flex flex-col gap-0.5">
                    <span className="text-xs text-muted">Shift</span>
                    <span className="flex gap-1">
                      <select className="ctl" value={allShift} onChange={(e) => setAllShift(e.target.value)}>
                        {SHIFT_OPTS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                      <button type="button" className="btn btn-secondary btn-sm" disabled={!allShift} onClick={() => applyAll({ shift: allShift })}>Apply</button>
                    </span>
                  </label>
                  <label className="flex flex-col gap-0.5">
                    <span className="text-xs text-muted">Department</span>
                    <span className="flex gap-1">
                      <select className="ctl" value={allDept} onChange={(e) => setAllDept(e.target.value)}>
                        <option value="">— pick —</option>
                        {depts.map((d) => <option key={d} value={d}>{deptLabel(d)}</option>)}
                      </select>
                      <button type="button" className="btn btn-secondary btn-sm" disabled={!allDept} onClick={() => applyAll({ dept: allDept as Dept }, true)} title="Set on the rows with no department">Rows without one</button>
                      <button type="button" className="btn btn-secondary btn-sm" disabled={!allDept} onClick={() => applyAll({ dept: allDept as Dept })} title="Set on every row">All rows</button>
                    </span>
                  </label>
                </div>
              </ModalSection>

              <div className="mt-3 overflow-x-auto rounded-lg border">
                <table className="w-full min-w-[60rem] border-collapse text-sm">
                  <thead className="bg-surface-2 text-xs text-muted">
                    <tr>
                      <th className="p-2 text-left">As written</th>
                      <th className="p-2 text-left">MO</th>
                      <th className="p-2 text-left">Component</th>
                      <th className="p-2 text-left">Department</th>
                      <th className="p-2 text-right">Pieces</th>
                      <th className="p-2 text-left">Day</th>
                      <th className="p-2 text-left">Shift</th>
                      <th className="p-2"><span className="sr-only">Remove</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.length === 0 && (
                      <tr><td colSpan={8} className="p-3 text-center text-muted">Nothing was read off the photo — add the rows by hand, or try a sharper photo.</td></tr>
                    )}
                    {rows.map((r) => {
                      // a fill-order refusal stands until the person ticks to record ahead
                      const issue = r.saved ? null : (r.outOfOrder?.length && r.confirmAhead ? null : r.error) ?? issueOf(r);
                      const dis = r.saved || saving;
                      const tint = r.saved ? "bg-ok-bg/40" : issue ? "bg-bad-bg/30" : r.unsure ? "bg-warn-bg/30" : "";
                      const ahead = !r.saved && !!r.outOfOrder?.length;
                      return (
                        <Fragment key={r.key}>
                        <tr className={`border-t align-top ${tint}`}>
                          <td className="p-2 text-xs text-muted min-w-[8rem] max-w-[14rem]">
                            {r.text || "—"}
                            {r.unsure && !r.saved && <span className="mt-0.5 flex items-center gap-1 font-semibold text-warn-fg"><TriangleAlert size={12} aria-hidden /> Hard to read — check it</span>}
                          </td>
                          <td className="p-2">
                            <select className="ctl min-w-[11rem]" value={r.mo} disabled={dis} aria-label="MO" onChange={(e) => edit(r.key, { mo: e.target.value, bom: orders.find((o) => o.mo === e.target.value)?.bom ?? "" })}>
                              <option value="">— pick the MO —</option>
                              {moOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                            </select>
                          </td>
                          <td className="p-2">
                            <select className="ctl" value={r.item} disabled={dis} aria-label="Component" onChange={(e) => edit(r.key, { item: e.target.value as EditRow["item"] })}>
                              <option value="">— pick —</option>
                              {ITEMS.map((it) => <option key={it} value={it}>{it} · {ITEM_NAME[it]}</option>)}
                            </select>
                          </td>
                          <td className="p-2">
                            <select className="ctl" value={r.dept} disabled={dis} aria-label="Department" onChange={(e) => edit(r.key, { dept: e.target.value as EditRow["dept"] })}>
                              <option value="">— pick —</option>
                              {depts.map((d) => <option key={d} value={d}>{deptLabel(d)}</option>)}
                            </select>
                          </td>
                          <td className="p-2 text-right">
                            <input type="number" min={1} step={1} inputMode="numeric" className="ctl w-20 text-right tabnum" value={r.qty || ""} disabled={dis} aria-label="Pieces" onChange={(e) => edit(r.key, { qty: Math.max(0, Math.trunc(Number(e.target.value) || 0)) })} />
                          </td>
                          <td className="p-2">
                            <input type="date" className="ctl" value={r.dayISO} max={answer.todayISO} disabled={dis} aria-label="Day" onChange={(e) => edit(r.key, { dayISO: e.target.value })} />
                          </td>
                          <td className="p-2">
                            <select className="ctl" value={r.shift} disabled={dis} aria-label="Shift" onChange={(e) => edit(r.key, { shift: e.target.value })}>
                              {SHIFT_OPTS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                            </select>
                          </td>
                          <td className="p-2">
                            {!r.saved && <button type="button" className="icon-btn" disabled={saving} onClick={() => remove(r.key)} aria-label="Remove the row" title="Remove the row"><Trash2 size={14} aria-hidden /></button>}
                          </td>
                        </tr>
                        {/* what the row says — under it across the table, so the fields keep their width */}
                        <tr className={tint}>
                          <td colSpan={8} className="px-2 pb-2 pt-0 text-left text-xs">
                            {/* pinned to the left edge, so a phone scrolled sideways still reads it */}
                            <div className="sticky left-2 max-w-[calc(100vw-5rem)]">
                            {r.saved ? (
                              <span className="flex items-center gap-1 font-semibold text-ok-fg"><CheckCircle2 size={14} aria-hidden /> Recorded on the Daily log</span>
                            ) : issue ? (
                              <span className="flex items-start gap-1 font-semibold text-bad-fg"><TriangleAlert size={14} className="mt-px shrink-0" aria-hidden /> {issue}</span>
                            ) : (
                              <span className="text-ok-fg">Ready to save</span>
                            )}
                            {ahead && (
                              <label className="mt-1 flex items-center gap-1.5 font-semibold">
                                <input type="checkbox" checked={!!r.confirmAhead} disabled={saving} onChange={(e) => setRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, confirmAhead: e.target.checked } : x)))} />
                                Record it anyway, ahead of those MOs
                              </label>
                            )}
                            </div>
                          </td>
                        </tr>
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <button type="button" className="btn btn-ghost btn-sm mt-2" onClick={addRow} disabled={saving}><Plus size={14} aria-hidden /> Add a row</button>

              {msg && <p role="status" className={`mt-2 text-sm font-semibold ${msg.ok ? "text-ok-fg" : "text-bad-fg"}`}>{msg.text}</p>}
            </>
          )}

          <ModalActions start={answer ? <span className="text-xs text-muted">{ready.length} ready{blocked ? ` · ${blocked} to fix` : ""} · read for {usdText(answer.costUsd)}</span> : undefined}>
            <button type="button" className="btn btn-ghost btn-sm" onClick={close} disabled={saving || reading}>{rows.some((r) => r.saved) ? "Done" : "Cancel"}</button>
            {answer && (
              <button type="button" className="btn btn-primary btn-sm" onClick={save} disabled={saving || ready.length === 0}>
                {saving ? <Loader2 size={14} className="animate-spin" aria-hidden /> : null} Save {ready.length || ""} row{ready.length === 1 ? "" : "s"}
              </button>
            )}
          </ModalActions>
        </Modal>
      )}
    </>
  );
}
