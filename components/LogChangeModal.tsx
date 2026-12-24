"use client";

import { useEffect, useId, useRef, useState, useTransition, type FormEvent, type ReactNode, type RefObject } from "react";
import { X } from "lucide-react";
import { componentName } from "@/lib/domain/componentName";
import { HoverSelect } from "@/components/HoverSelect";
import { MovedMos } from "@/components/MovedMos";
import { Modal, ModalActions, ModalSection } from "@/components/Modal";
import { Button, Checkbox, DateInput, IconButton } from "@/components/primitives";
import { useLeaveGuard } from "@/components/useUnsaved";
import { fixVocab, reviewLog, saveLog } from "@/app/records/actions";
import { FIELD_NAME, fixOf, moFill, savedAs, NO_PICKS, rowsWord, SHIFT_PICKS, type Change } from "@/components/logChange";
import { fixOptions, type FixField, type FixPicks, type LogEntry, type LogFix } from "@/lib/tracking/recordingLog";
import type { LogChange } from "@/lib/server/tracking";

// The Log's fix / void / put back popup (#931), loaded with its first use (ADR 0117).

/** A change's review as the server answered it. */
type LogReviewed = Extract<Awaited<ReturnType<typeof reviewLog>>, { ok: true }>["data"];

interface ChangeProps {
  change: Change; onClose: () => void; onDone: (c: Change) => void;
  /** the review mark of the paper the rows came from (#1003): a change on a reviewed paper needs its reason */
  reviewed?: { by: string | null };
}

/** Fix / void / put back: the form (a fix's fields, a void's reason), then the review (the MOs whose figures move), then
 *  Confirm. Nothing is written before Confirm; a review taken before someone else recorded is asked again. */
function useChange({ change, reviewed: mark, onClose, onDone, beside = false }: ChangeProps & { /** beside the paper: the quantity first, what a paper rarely gets wrong folded */ beside?: boolean }) {
  const [fix, setFix] = useState<LogFix | null>(change.kind === "fix" ? change.preset ?? fixOf(change.row) : null);
  // several rows fixed together (#931): a field typed or picked here goes on every row, a field left empty keeps each row's own
  const [bulk, setBulk] = useState<Partial<LogFix>>({});
  const [reason, setReason] = useState(change.kind === "void" ? change.reason ?? "" : "");
  const [review, setReview] = useState<LogReviewed | null>(null);
  // known where the change was opened, else from the review itself (an attendance row put back)
  const reviewed = mark ?? (review?.reviewed ? { by: null } : undefined);
  const [anyway, setAnyway] = useState<ReadonlySet<number>>(new Set());
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  // a fix or a reason typed and not saved: the popup's ways out ask first (#265)
  const typed = (change.kind === "fix" && JSON.stringify(fix) !== JSON.stringify(fixOf(change.row))) || (change.kind === "fixes" && Object.keys(bulk).length > 0) || reason.trim() !== "";
  const { guard, dialog: leaveDialog } = useLeaveGuard(typed && (change.kind === "fix" || change.kind === "fixes" ? "The fix typed here" : "The reason typed here"));
  const [picks, setPicks] = useState<FixPicks | null>(null);
  const formId = useId();
  // the lists a fix picks from, fetched when the fix opens (#904): the row's BoM's parts first, its line's orders first
  const form = change.kind === "fix" || (change.kind === "fixes" && !change.fixes);
  useEffect(() => { if (form) void fixVocab().then((r) => setPicks(r.ok ? r.data : null)).catch(() => setPicks(null)); }, [form]);
  // what the form shows: the row fixed, or for several rows the first row under the fields typed
  const shownFix = change.kind === "fix" ? fix : change.kind === "fixes" && !change.fixes ? { ...fixOf(change.rows[0]), ...bulk } : null;
  const line = change.kind === "fix" ? change.row.line : change.kind === "fixes" ? change.rows[0].line : null;
  const options = shownFix && line ? fixOptions(picks ?? NO_PICKS, shownFix, line) : null;
  const fixes = change.kind !== "fixes" ? null : change.fixes ?? change.rows.map((r) => ({ id: r.id, fix: { ...fixOf(r), ...bulk }, was: fixOf(r) }));
  const input: LogChange | null = change.kind === "fix" ? (fix && { kind: "fix", id: change.row.id, fix, was: fixOf(change.row), anyway: [...anyway] })
    : change.kind === "fixes" ? { kind: "fixes", fixes: fixes!, anyway: [...anyway] }
      : change.kind === "void" ? { kind: "void", ids: change.ids, reason } : { kind: "restore", ids: change.ids, anyway: [...anyway] };
  // a flagged row (already recorded, a possible re-read, its paper recorded again) needs its own tick (REC-3)
  const undecided = review?.flags.filter((f) => !anyway.has(f.id)).length ?? 0;
  const tick = (id: number, on: boolean) => setAnyway((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; });
  const title = change.kind === "fix" ? "Fix a production row" : change.kind === "fixes" ? (change.fixes ? `Undo the fix of ${rowsWord(change.rows.length)}` : `Fix ${rowsWord(change.rows.length)} together`)
    : change.kind === "void" ? `Void ${change.what}` : `Put back ${change.what}`;
  // an empty quantity is no quantity (never 0): the server says so, as for a row of Record papers (REC-4)
  const valueOf = (k: keyof LogFix, v: string) => (k === "qty" ? (v === "" ? null : Number(v)) : v);
  const set = (k: keyof LogFix, v: string) => {
    setReview(null);
    if (change.kind === "fixes") setBulk((b) => { const n = { ...b }; if (v === "") delete n[k]; else Object.assign(n, { [k]: valueOf(k, v) }); return n; });
    else setFix((f) => (f ? { ...f, [k]: valueOf(k, v) } : f));
  };
  // an MO picked brings its FG and BOM (an order has one): the review shows what moves before Confirm
  const pickMo = (mo: string) => {
    set("mo", mo);
    const fill = moFill(picks, mo);
    if (change.kind === "fixes") setBulk((b) => ({ ...b, ...fill })); else setFix((f) => (f ? { ...f, ...fill } : f));
  };
  const kept = (field: keyof LogFix) => change.kind === "fixes" && !(field in bulk);
  const pick = (field: FixField) => shownFix && options && (
    <HoverSelect hover={false} label={FIELD_NAME[field]} value={kept(field) ? "" : shownFix[field]} options={options[field]} onChange={(v) => (field === "mo" ? pickMo(v) : set(field, v))}
      display={kept(field) ? "Each row's own" : (field === "part" ? componentName(shownFix.part) : shownFix[field]) || (field === "mo" ? "The engine picks" : picks ? "—" : "Loading…")} />
  );
  const submit = (e: FormEvent) => { e.preventDefault(); if (!review) doReview(); else if (!undecided) doSave(); };

  const doReview = () => start(async () => {
    setError("");
    if (!input) return;
    const r = await reviewLog({ change: input }).catch(() => ({ ok: false as const, error: "The review could not be made: try again." }));
    if (r.ok) { setReview(r.data); setAnyway(new Set()); } else setError(r.error);
  });
  // a cell changed in place, an undo: what to save is known, so the review comes at once (a second Enter saves)
  const ready = (change.kind === "fix" && !!change.preset) || (change.kind === "fixes" && !!change.fixes) || (change.kind === "void" && !!change.reason) || change.kind === "restore";
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the popup opens
  useEffect(() => { if (ready) doReview(); }, []);
  const doSave = () => review && input && start(async () => {
    setError("");
    const r = await saveLog({ change: input, at: review.at, reason }).catch(() => ({ ok: false as const, code: undefined, error: "Not saved: check your connection and try again." }));
    if (r.ok) { onClose(); onDone(savedAs(change, input)); return; }
    setError(r.error);
    if (r.code === "stale") setReview(null);
  });

  const qtyBox = useRef<HTMLInputElement>(null);
  // on a narrow screen the paper opens as a popup, which takes the focus as it opens: the quantity asks for it after
  useEffect(() => {
    if (!beside) return;
    const t = setTimeout(() => { qtyBox.current?.focus({ preventScroll: true }); qtyBox.current?.select(); }, 60);
    return () => clearTimeout(t);
  }, [beside]);
  const day = shownFix && <label>Day<DateInput compact required={!kept("day")} value={kept("day") ? "" : shownFix.day} onChange={(e) => set("day", e.target.value)} /></label>;
  const shift = shownFix && <label>Shift<HoverSelect hover={false} label="Shift" value={kept("shift") ? "" : shownFix.shift} options={SHIFT_PICKS} onChange={(v) => set("shift", v)} display={kept("shift") ? "Each row's own" : undefined} /></label>;
  const qty = shownFix && <label>Qty<input ref={qtyBox} className="ctl tabnum" type="number" inputMode="numeric" min={1} step={1} required={!kept("qty")} value={kept("qty") ? "" : shownFix.qty ?? ""} placeholder={kept("qty") ? "Each row's own" : undefined} onChange={(e) => set("qty", e.target.value)} /></label>;
  const stage = <label>Stage{pick("stage")}</label>, machine = <label>Machine{pick("machine")}</label>, fg = <label>FG{pick("fg")}</label>, part = <label>Part{pick("part")}</label>, mo = <label>MO{pick("mo")}</label>, bom = <label>BOM{pick("bom")}</label>;

  const body = (
    <>
      {leaveDialog}
      <form id={formId} onSubmit={submit}>
      {shownFix && (beside ? (
        <>
          <div className="fix-grid">{qty}{part}{machine}{stage}{mo}{shift}</div>
          <details className="fix-more"><summary>Day, FG and BOM</summary><div className="fix-grid">{day}{fg}{bom}</div></details>
        </>
      ) : (
        <ModalSection title={change.kind === "fixes" ? `The ${rowsWord(change.rows.length)}` : "The row"} hint={change.kind === "fixes" ? "A field set here goes on every row; a field left as it is keeps each row's own." : undefined}>
          <div className="fix-grid">{day}{shift}{stage}{machine}{fg}{part}{qty}{mo}{bom}</div>
        </ModalSection>
      ))}
      {(change.kind !== "restore" || reviewed) && (
        <label className="fix-reason"><span className={beside && !reviewed ? "sr-only" : undefined}>{change.kind === "void" ? "Why is it voided?" : reviewed ? `Why? Its paper was reviewed${reviewed.by ? ` by ${reviewed.by}` : ""}: the reason is kept in Change history` : "Why (optional)"}</span>
          <input className="ctl w-full" type="text" value={reason} onChange={(e) => { setReason(e.target.value); if (change.kind === "void") setReview(null); }} placeholder={change.kind === "void" ? "A paper read twice, a wrong day…" : beside && !reviewed ? "Why (optional)" : "What was wrong"} maxLength={300} />
        </label>
      )}
      </form>
      {review && review.flags.length > 0 && (
        <ModalSection title={change.kind === "fix" || change.kind === "fixes" ? "Already recorded" : "Recorded again since"} hint={change.kind === "fix" || change.kind === "fixes" ? "The fixed row meets another row still counted. Tick it only if it should count twice." : "Each of these meets a row recorded while it was voided. Tick a row only if it should count twice."}>
          <ul className="grid gap-2 text-sm">
            {review.flags.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center justify-center gap-2">
                <b>{f.what}</b>
                <span className="font-semibold text-warn-fg">{f.why.join(" · ")}</span>
                <Checkbox warn label={change.kind === "fix" || change.kind === "fixes" ? "Save anyway" : "Put back anyway"} checked={anyway.has(f.id)} onChange={(e) => tick(f.id, e.target.checked)} />
              </li>
            ))}
          </ul>
        </ModalSection>
      )}
      {review && (
        <ModalSection title="What it changes" hint="The engine run with and without it, every MO whose figures move.">
          <MovedMos moved={review.moved} />
        </ModalSection>
      )}
      {error && <p className="text-sm font-semibold text-bad-fg" role="alert">{error}</p>}
      <ModalActions start={review && !beside ? <span className="text-sm text-muted">{review.rows} row{review.rows === 1 ? "" : "s"}</span> : null}>
        <Button variant="ghost" onClick={() => guard(onClose)} disabled={pending}>Cancel</Button>
        {review
          ? <Button type="submit" form={formId} variant={change.kind === "void" ? "danger-solid" : "primary"} busy={pending} busyLabel="Saving…" disabled={undecided > 0 || (!!reviewed && !reason.trim())} title={undecided ? "Tick each flagged row, or Cancel" : reviewed && !reason.trim() ? "Its paper was reviewed: say why first" : undefined}>Confirm</Button>
          : <Button type="submit" form={formId} variant="primary" busy={pending} busyLabel="Checking…" disabled={(change.kind === "void" || !!reviewed) && !reason.trim()} title={reviewed && !reason.trim() ? "Its paper was reviewed: say why first" : undefined}>Review</Button>}
      </ModalActions>
    </>
  );
  return { title, pending, guard, body };
}

export function ChangeModal(props: ChangeProps) {
  const c = useChange(props);
  return <Modal title={c.title} busy={c.pending} onClose={() => c.guard(props.onClose)} width="max-w-2xl">{c.body}</Modal>;
}

/** One row's fix beside its paper (#1270), over the photo in the paper's own panel or, with no paper kept, in the page's
 *  side panel: the part and its Parts # named on top, the cursor on the quantity, the list usable all along. `guardRef` is
 *  how another row or paper asks before it drops what is typed. */
export function FixPanel({ row, look, guardRef, ...props }: ChangeProps & {
  row: LogEntry;
  /** why the row needs a look and the button that says it is right */
  look?: ReactNode;
  guardRef: RefObject<((go: () => void) => void) | null>;
}) {
  const c = useChange({ ...props, beside: true });
  useEffect(() => { guardRef.current = c.guard; return () => { guardRef.current = null; }; });
  const leave = () => c.guard(props.onClose);
  return (
    <section className="fix-panel" aria-label={c.title} onKeyDown={(e) => { if (e.key === "Escape" && !e.defaultPrevented && !c.pending) { e.stopPropagation(); leave(); } }}>
      <div className="fix-panel-head">
        <div className="min-w-0">
          <h3>{componentName(row.part) || "No part name"}</h3>
          <p>{[row.partsName || (row.partsNo && `Parts # ${row.partsNo}`), row.bom || row.fg].filter(Boolean).join(", ")}</p>
        </div>
        <IconButton icon={X} label="Close the fix" onClick={leave} />
      </div>
      {look}
      {c.body}
    </section>
  );
}
