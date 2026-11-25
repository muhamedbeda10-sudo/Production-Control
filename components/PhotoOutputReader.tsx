"use client";

import { Fragment, useId, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Camera, CheckCircle2, Expand, Loader2, Plus, Trash2, TriangleAlert } from "lucide-react";
import { Modal, ModalActions } from "@/components/Modal";
import { AiReadingCard } from "@/components/AiReadingCard";
import { PhotoViewer } from "@/components/PhotoViewer";
import { ITEMS, ITEM_NAME } from "@/lib/domain/constants";
import {
  PHOTO_MAX_IMAGES, PHOTO_MAX_PAYLOAD, photoDeptLabel, photoMatch, photoRowIssue, resolvePhotoTarget,
  sheetDept, type PhotoLine, type PhotoMatch, type PhotoOrder, type PhotoRow, type PhotoSheet,
} from "@/lib/domain/photoOutput";
import { usdText } from "@/lib/domain/ai";
import { savePhotoOutput, type PhotoSaveResult } from "@/app/tracker/photoActions";
import type { Ahead } from "@/lib/domain/groupSpread";

// The Plan Tracker's "Read a photo" — the transformers' sheet and the LV
// panels' alike: a department's production sheet photographed (or picked from
// the gallery), read by the AI (Opus) into rows, shown here to check, and
// recorded only on Save (app/tracker/photoActions.ts). Each photo is a sheet
// of its own, read on its own: its rows sit under its header, where its
// department and day are set once for all of them — one upload can carry
// several departments' sheets. Each row's code
// is what the AI read, as it read it, coloured by how it matches: green an
// open MO or BOM read clearly, yellow matched but hard to read, red nothing
// open — typed over to correct it. An MO records on that order; a BOM is
// spread over its open orders as the tracker's merged row spreads them (the
// weekly plans' MOs first on the transformers). The photo opens large in the
// app (components/PhotoViewer.tsx).

/** The longest side a photo is shrunk to before it is sent — sharp enough for handwriting. */
const MAX_SIDE = 2000;

interface ReadAnswer {
  sheets: PhotoSheet[];
  orders: PhotoOrder[];
  depts: string[];
  slot: { dayISO: string };
  todayISO: string;
  costUsd: number;
}

/** A sheet (one photo) as the popup edits it: its department and day, set
 *  once in its header for every row read off it. */
interface SheetState {
  dept: string;
  day: string;
  note: string;
  error: string | null;
  truncated: boolean;
}

/** A row as the popup edits it. */
interface EditRow extends PhotoRow {
  saved?: boolean;
  error?: string;
  outOfOrder?: Ahead[];
  confirmAhead?: boolean;
}

/** Each try's longest side and JPEG quality: the next, smaller one when the
 *  photos together would pass what one request may carry (PHOTO_MAX_PAYLOAD). */
const SHRINK_STEPS = [{ side: MAX_SIDE, quality: 0.88 }, { side: 1600, quality: 0.8 }, { side: 1280, quality: 0.72 }];

/** The photos as JPEG base64, as sharp as one request can carry them all. */
async function shrinkAll(files: File[]): Promise<{ mediaType: "image/jpeg"; data: string }[]> {
  let images: { mediaType: "image/jpeg"; data: string }[] = [];
  for (const step of SHRINK_STEPS) {
    images = await Promise.all(files.map((f) => shrink(f, step.side, step.quality)));
    if (images.reduce((n, im) => n + im.data.length, 0) <= PHOTO_MAX_PAYLOAD) return images;
  }
  throw new Error("The photos are too large to send together — send fewer at once.");
}

/** A photo as JPEG base64, its longest side at most `maxSide`. */
async function shrink(file: File, maxSide: number, quality: number): Promise<{ mediaType: "image/jpeg"; data: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`${file.name} is not a photo the browser can open.`));
      el.src = url;
    });
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("The browser could not prepare the photo.");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL("image/jpeg", quality).split(",")[1] ?? "";
    return { mediaType: "image/jpeg", data };
  } finally {
    URL.revokeObjectURL(url);
  }
}

const MATCH_LOOK: Record<PhotoMatch, string> = {
  sure: "border-ok-fg bg-ok-bg text-ok-fg",
  unsure: "border-warn-fg bg-warn-bg text-warn-fg",
  none: "border-bad-fg bg-bad-bg text-bad-fg",
};
const MATCH_WORD: Record<PhotoMatch, string> = { sure: "Matched", unsure: "Hard to read — check it", none: "No open MO or BOM" };

/** `iconOnly`: the camera alone, its name in the tooltip (the Plan Tracker's bar). */
export function PhotoOutputReader({ depts, line = "TR", iconOnly = false }: { depts: string[]; line?: PhotoLine; iconOnly?: boolean }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [reading, setReading] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<ReadAnswer | null>(null);
  const [rows, setRows] = useState<EditRow[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [viewing, setViewing] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, startSave] = useTransition();
  const [nextKey, setNextKey] = useState(0);
  // each photo a sheet: its department and day, set once for its rows
  const [sheets, setSheets] = useState<SheetState[]>([]);
  // the sheet shown large beside the rows
  const [active, setActive] = useState(0);

  const lv = line === "LV";
  const orders = useMemo(() => answer?.orders ?? [], [answer]);
  // what the code field suggests: every open MO, then every BOM once
  const codes = useMemo(() => {
    const boms = [...new Set(orders.map((o) => o.bom))];
    return [...orders.map((o) => ({ value: o.mo, label: o.bom })), ...boms.map((b) => ({ value: b, label: `BOM · ${orders.filter((o) => o.bom === b).length} orders` }))];
  }, [orders]);
  const sheetOf = (r: EditRow): SheetState => sheets[r.sheet] ?? { dept: "", day: "", note: "", error: null, truncated: false };
  const issueOf = (r: EditRow) => photoRowIssue({ ...r, dept: sheetOf(r).dept }, orders, depts, line);
  const open = !!answer || reading || !!readError;
  const setSheet = (i: number, patch: Partial<SheetState>) => setSheets((ss) => ss.map((x, j) => (j === i ? { ...x, ...patch } : x)));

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
      const images = await shrinkAll(list);
      const res = await fetch(`/api/ai/read-output?line=${line}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ images }) });
      const body = (await res.json().catch(() => ({}))) as Partial<ReadAnswer> & { error?: string };
      if (!res.ok || !body.sheets) throw new Error(body.error || (res.status === 413 ? "The photos are too large to send together — send fewer at once." : res.status === 504 ? "The read took too long — try one photo at a time." : `The photo could not be read (error ${res.status}) — try again.`));
      const a = body as ReadAnswer;
      setAnswer(a);
      // each sheet opens on its own date when it shows one, else the day
      // being recorded now; on the department most of its rows name
      setSheets(a.sheets.map((x) => ({ dept: sheetDept(x.rows, depts), day: x.sheetDate ?? a.slot.dayISO, note: x.note, error: x.error, truncated: x.truncated })));
      setActive(0);
      const all = a.sheets.flatMap((x) => x.rows);
      setRows(all);
      setNextKey(all.length);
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
    setSheets([]);
    setReadError(null);
    setMsg(null);
  }

  const edit = (key: string, patch: Partial<EditRow>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch, error: undefined, outOfOrder: undefined, confirmAhead: undefined } : r)));
  const remove = (key: string) => setRows((rs) => rs.filter((r) => r.key !== key));
  const addRow = (sheet: number) => {
    setRows((rs) => [...rs, { key: `n${nextKey}`, sheet, target: "", item: "", dept: "", qty: 0, text: "", unsure: false }]);
    setNextKey((k) => k + 1);
  };

  const pendingRows = rows.filter((r) => !r.saved);
  // a row refused for running ahead of its BOM's fill order waits for its tick
  const ready = pendingRows.filter((r) => !issueOf(r) && sheetOf(r).day && !(r.outOfOrder?.length && !r.confirmAhead));
  const blocked = pendingRows.length - ready.length;

  function save() {
    setMsg(null);
    startSave(async () => {
      const res = await savePhotoOutput(ready.map((r) => ({ key: r.key, target: r.target, item: r.item, dept: sheetOf(r).dept, qty: r.qty, dayISO: sheetOf(r).day, outOfOrder: !!r.confirmAhead })), line);
      if (res.error && res.results.length === 0) { setMsg({ ok: false, text: res.error }); return; }
      const byKey = new Map<string, PhotoSaveResult>(res.results.map((x) => [x.key, x]));
      setRows((rs) => rs.map((r) => {
        const x = byKey.get(r.key);
        if (!x) return r;
        return x.ok ? { ...r, saved: true, error: undefined, outOfOrder: undefined } : { ...r, error: x.error, outOfOrder: x.outOfOrder };
      }));
      const okN = res.results.filter((x) => x.ok).length;
      const badN = res.results.length - okN;
      setMsg({ ok: badN === 0, text: badN === 0 ? `${okN} row${okN === 1 ? "" : "s"} recorded.` : `${okN} recorded, ${badN} not — each says why.` });
      if (okN > 0) router.refresh();
    });
  }

  const cols = lv ? 4 : 5;
  return (
    <>
      <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => void pick(e.target.files)} aria-hidden tabIndex={-1} />
      <button
        type="button"
        className={`btn btn-secondary btn-sm whitespace-nowrap ${iconOnly ? "!px-2" : ""}`}
        onClick={() => fileRef.current?.click()}
        disabled={reading}
        title="Photograph a department's production sheet — the AI (Opus) reads it, you check the rows, then save"
      >
        {reading ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Camera size={14} aria-hidden />}
        <span className={iconOnly ? "sr-only" : "max-sm:sr-only"}>Read a photo</span>
      </button>

      {open && (
        <Modal title="Production from a photo" icon={Camera} tone="ai" width="max-w-[min(1400px,96vw)]" busy={saving || reading} focusField={false} onClose={close}>
          <div className="grid grid-cols-1 gap-4 lg:h-[70dvh] lg:grid-cols-[minmax(240px,30%)_minmax(0,1fr)]">
            {/* the photo, large — opens in the viewer */}
            <aside className="flex min-h-0 min-w-0 flex-col gap-2">
              {previews.length > 0 && (
                <button type="button" onClick={() => setViewing(active)} className="group relative min-h-0 overflow-hidden rounded-lg border bg-surface-2 max-lg:h-36 lg:flex-1" title="Open the photo — turn and zoom it">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={previews[active] ?? previews[0]} alt={`Sheet ${active + 1}`} className="h-full w-full object-contain" />
                  {previews.length > 1 && <span className="absolute start-2 top-2 rounded-md bg-black/60 px-2 py-0.5 text-xs font-bold text-white">Sheet {active + 1}</span>}
                  <span className="absolute bottom-2 end-2 inline-flex items-center gap-1 rounded-md bg-black/60 px-2 py-1 text-xs font-semibold text-white"><Expand size={12} aria-hidden /> Open</span>
                </button>
              )}
              {previews.length > 1 && (
                <div className="flex gap-1.5 overflow-x-auto">
                  {previews.map((u, i) => (
                    <button key={u} type="button" onClick={() => setActive(i)} aria-pressed={i === active} className={`relative shrink-0 overflow-hidden rounded border-2 ${i === active ? "border-brand" : "border-transparent"}`} title={`Show sheet ${i + 1}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={u} alt={`Sheet ${i + 1}`} className="h-14 w-14 object-cover" />
                      <span className="absolute bottom-0 start-0 rounded-tr bg-black/60 px-1 text-[10px] font-bold text-white">{i + 1}</span>
                    </button>
                  ))}
                </div>
              )}
              {sheets[active]?.note && <p className="text-xs text-muted">{sheets[active].note}</p>}
            </aside>

            <section className="flex min-h-0 min-w-0 flex-col gap-2">
              {reading && (
                <AiReadingCard
                  title={previews.length > 1 ? `The AI is reading your ${previews.length} photos` : "The AI is reading your photo"}
                  steps={["Looking at the handwriting", "Reading the rows", "Matching the MOs and components", "Double-checking the numbers"]}
                  stepSeconds={6}
                  hint="Usually under a minute. Rows it isn’t sure about come up in amber for you to check."
                />
              )}
              {readError && <p role="alert" className="text-sm font-semibold text-bad-fg">{readError}</p>}
              {answer && (
                <>
                  <div className="flex flex-wrap items-center justify-end gap-2 text-xs text-muted" aria-label="Colours">
                    {(["sure", "unsure", "none"] as const).map((m) => (
                      <span key={m} className="inline-flex items-center gap-1"><span className={`h-2.5 w-2.5 rounded-full border ${MATCH_LOOK[m]}`} aria-hidden />{MATCH_WORD[m]}</span>
                    ))}
                  </div>

                  <datalist id={listId}>{codes.map((c) => <option key={c.value} value={c.value} label={c.label} />)}</datalist>
                  <div className="min-h-0 flex-1 overflow-auto rounded-lg border">
                    <table className="w-full border-collapse text-sm">
                      <thead className="sticky top-0 z-10 bg-surface-2 text-xs text-muted">
                        <tr>
                          <th className="p-2 !text-left">MO / BOM</th>
                          {!lv && <th className="p-2 text-left">Component</th>}
                          <th className="p-2 text-right">Pieces</th>
                          <th className="p-2 !text-left max-md:hidden">On the sheet</th>
                          <th className="w-10 p-2"><span className="sr-only">Remove</span></th>
                        </tr>
                      </thead>
                      <tbody>
                        {sheets.map((sh, si) => {
                          const own = rows.filter((r) => r.sheet === si);
                          return (
                          <Fragment key={`sheet${si}`}>
                            {/* the sheet's header: its department and day, for every row under it */}
                            <tr className={`border-t-2 ${si === active ? "bg-brand-light/40" : "bg-surface-2/60"}`}>
                              <td colSpan={cols} className="p-2 !text-left">
                                <div className="flex flex-wrap items-center gap-2 text-sm">
                                  <button type="button" onClick={() => setActive(si)} className="inline-flex items-center gap-1.5 font-bold" title="Show this sheet's photo">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    {previews[si] && <img src={previews[si]} alt="" className="h-8 w-8 rounded border object-cover" />}
                                    Sheet {si + 1}
                                  </button>
                                  <select className={`ctl ${sh.dept ? "" : "border-bad-fg"}`} value={sh.dept} onChange={(e) => setSheet(si, { dept: e.target.value })} disabled={saving} aria-label={`Sheet ${si + 1}: ${lv ? "stage" : "department"}`}>
                                    <option value="">— {lv ? "stage" : "department"} —</option>
                                    {depts.map((d) => <option key={d} value={d}>{photoDeptLabel(line, d)}</option>)}
                                  </select>
                                  <input type="date" className="ctl" value={sh.day} max={answer.todayISO} onChange={(e) => setSheet(si, { day: e.target.value })} disabled={saving} aria-label={`Sheet ${si + 1}: day`} />
                                  <span className="text-xs text-muted">{own.length} row{own.length === 1 ? "" : "s"}</span>
                                  <button type="button" className="btn btn-ghost btn-sm ms-auto" onClick={() => addRow(si)} disabled={saving}><Plus size={14} aria-hidden /> Row</button>
                                </div>
                                {sh.error && <p className="mt-1 text-xs font-semibold text-bad-fg">{sh.error}</p>}
                                {sh.truncated && <p className="mt-1 text-xs text-warn-fg">The sheet was too long to read at once — the last lines may be missing.</p>}
                                {!sh.error && own.length === 0 && <p className="mt-1 text-xs text-muted">Nothing was read off this photo — add the rows by hand, or try a sharper photo.</p>}
                              </td>
                            </tr>
                        {own.map((r) => {
                          const match = photoMatch(r, orders);
                          const t = resolvePhotoTarget(r.target, orders);
                          // a fill-order refusal stands until the person ticks to record ahead
                          const issue = r.saved ? null : (r.outOfOrder?.length && r.confirmAhead ? null : r.error) ?? issueOf(r);
                          const dis = r.saved || saving;
                          const where = !t ? "" : t.kind === "mo" ? t.bom : `${t.mos.length} order${t.mos.length === 1 ? "" : "s"} · ${lv ? "in plan order" : "weekly plans first"}${t.held.length ? ` · ${t.held.length} on hold` : ""}`;
                          return (
                            <Fragment key={r.key}>
                              <tr className={`border-t align-top ${r.saved ? "bg-ok-bg/40" : ""}`}>
                                <td className="p-2 !text-left">
                                  <input
                                    list={listId}
                                    className={`ctl w-full min-w-[11rem] max-w-sm font-semibold tabnum ${r.saved ? "" : MATCH_LOOK[match]}`}
                                    value={r.target}
                                    disabled={dis}
                                    aria-label="MO or BOM"
                                    title={MATCH_WORD[match]}
                                    placeholder="Type the MO or BOM"
                                    // typed by the person: what they typed is what they meant
                                    onChange={(e) => edit(r.key, { target: e.target.value, unsure: false })}
                                  />
                                  {where && <div className="mt-0.5 text-xs text-muted">{where}</div>}
                                </td>
                                {!lv && (
                                  <td className="p-2">
                                    <select className={`ctl ${r.item ? "" : "border-bad-fg"}`} value={r.item} disabled={dis} aria-label="Component" onChange={(e) => edit(r.key, { item: e.target.value as EditRow["item"] })}>
                                      <option value="">— pick —</option>
                                      {ITEMS.map((it) => <option key={it} value={it}>{it} · {ITEM_NAME[it]}</option>)}
                                    </select>
                                  </td>
                                )}
                                <td className="p-2 text-right">
                                  <input type="number" min={1} step={1} inputMode="numeric" className="ctl w-20 text-right tabnum" value={r.qty || ""} disabled={dis} aria-label="Pieces" onChange={(e) => edit(r.key, { qty: Math.max(0, Math.trunc(Number(e.target.value) || 0)) })} />
                                </td>
                                <td className="p-2 !text-left text-xs text-muted max-md:hidden">{r.text || "—"}</td>
                                <td className="p-2 text-center">
                                  {r.saved
                                    ? <CheckCircle2 size={16} className="inline text-ok-fg" aria-label="Recorded" />
                                    : <button type="button" className="icon-btn" disabled={saving} onClick={() => remove(r.key)} aria-label="Remove the row" title="Remove the row"><Trash2 size={14} aria-hidden /></button>}
                                </td>
                              </tr>
                              {(issue || (!r.saved && r.outOfOrder?.length)) && (
                                <tr>
                                  <td colSpan={cols} className="px-2 pb-2 pt-0 !text-left text-xs">
                                    {issue && <span className="flex items-start gap-1 font-semibold text-bad-fg"><TriangleAlert size={13} className="mt-px shrink-0" aria-hidden /> {issue}</span>}
                                    {!r.saved && !!r.outOfOrder?.length && (
                                      <label className="mt-1 flex items-center gap-1.5 font-semibold">
                                        <input type="checkbox" checked={!!r.confirmAhead} disabled={saving} onChange={(e) => setRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, confirmAhead: e.target.checked } : x)))} />
                                        Record it anyway, ahead of those MOs
                                      </label>
                                    )}
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          );
                        })}
                          </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </section>
          </div>

          <ModalActions start={answer ? <span className={`text-xs ${msg ? (msg.ok ? "font-semibold text-ok-fg" : "font-semibold text-bad-fg") : "text-muted"}`} role="status">{msg ? msg.text : `${ready.length} ready${blocked ? ` · ${blocked} to fix` : ""} · read for ${usdText(answer.costUsd)}`}</span> : undefined}>
            <button type="button" className="btn btn-ghost btn-sm" onClick={close} disabled={saving || reading}>{rows.some((r) => r.saved) ? "Done" : "Cancel"}</button>
            {answer && (
              <button type="button" className="btn btn-primary btn-sm" onClick={save} disabled={saving || ready.length === 0}>
                {saving ? <Loader2 size={14} className="animate-spin" aria-hidden /> : null} Save {ready.length || ""} row{ready.length === 1 ? "" : "s"}
              </button>
            )}
          </ModalActions>
        </Modal>
      )}
      {viewing !== null && previews.length > 0 && <PhotoViewer urls={previews} start={viewing} onClose={() => setViewing(null)} />}
    </>
  );
}
