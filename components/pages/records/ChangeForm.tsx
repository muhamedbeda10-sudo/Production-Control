"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode, type RefObject } from "react";
import { Button, Checkbox, Combobox, DateInput, Dialog, Field, Notice, NumberInput, Select, TextInput } from "hadi-ui";
import { fixVocab, reviewLog, saveLog } from "@/app/records/actions";
import { MovedOrders } from "@/components/pages/MovedOrders";
import { useLinksAsk } from "@/components/pages/useLinksAsk";
import { FIELD_NAME, fixOf, moFill, savedAs, NO_PICKS, rowsWord, SHIFT_PICKS, type Change } from "@/components/logChange";
import { componentName } from "@/lib/domain/componentName";
import type { LogChange } from "@/lib/server/tracking";
import { EXTRA_KINDS, type ExtraKind } from "@/lib/tracking/extraWork";
import { fixOptions, type FixField, type FixOption, type FixPicks, type LogFix } from "@/lib/tracking/recordingLog";

// A change on recorded rows (H4, #931, #1270) on the new pages: the row's fields (or the reason of a void), then what it
// moves on the orders, then Save. Nothing is written before Save; a review taken before someone else recorded is asked
// again; a row of a reviewed photo needs its reason. Never a delete: a void keeps the row, struck through.

const NOT_REACHED = "Not saved: check your connection and try again.";
type LogReviewed = Extract<Awaited<ReturnType<typeof reviewLog>>, { ok: true }>["data"];
export interface ChangeProps {
  change: Change; onClose: () => void; onDone: (c: Change) => void;
  /** Its photo was reviewed: the change needs its reason. */ reviewed?: { by: string | null };
}

/** The choices of a long list, each found by its words: an order by its BoM too. */
const choices = (opts: readonly FixOption[]) => opts.filter((o) => o.value).map((o) => ({ value: o.value, label: o.hint ? `${o.label}, ${o.hint}` : o.label }));

/** The lists a fix and a typed row pick from, read once when first asked for. */
export function useFixPicks(on: boolean): FixPicks | null {
  const [picks, setPicks] = useState<FixPicks | null>(null);
  useEffect(() => { if (on) void fixVocab().then((r) => setPicks(r.ok ? r.data : null)).catch(() => setPicks(null)); }, [on]);
  return picks;
}

/** One field picked from the row's own lists: its BoM's parts and its line's orders first. */
export function PickField({ field, fix, line, picks, value, onChange, own }: { field: FixField; fix: LogFix; line: Parameters<typeof fixOptions>[2]; picks: FixPicks | null; value: string; onChange: (v: string) => void; /** each row keeps its own */ own?: boolean }) {
  return <Combobox label={FIELD_NAME[field]} options={choices(fixOptions(picks ?? NO_PICKS, fix, line)[field])} value={value || null} onChange={(v) => onChange(v ?? "")}
    placeholder={own ? "Each row's own" : field === "mo" ? "The app picks" : picks ? "None" : "Loading"} />;
}

const titleOf = (c: Change) => (c.kind === "fix" ? "Fix the row" : c.kind === "fixes" ? (c.fixes ? `Undo the fix of ${rowsWord(c.rows.length)}` : `Fix ${rowsWord(c.rows.length)} together`) : c.kind === "extra" ? `What kind of work was ${c.what}?` : c.kind === "void" ? `Void ${c.what}` : `Put back ${c.what}`);

function useChange({ change, reviewed: mark, onClose, onDone, brief }: ChangeProps & { /** beside a photo: what is mended most stands first, the rest on a press */ brief?: boolean }) {
  const [whole, setWhole] = useState(!brief), form = useRef<HTMLFormElement>(null);
  const [fix, setFix] = useState<LogFix | null>(change.kind === "fix" ? change.preset ?? fixOf(change.row) : null);
  // several rows together: a field set here goes on every row, a field left empty keeps each row's own
  const [bulk, setBulk] = useState<Partial<LogFix>>({});
  const [reason, setReason] = useState(change.kind === "void" ? change.reason ?? "" : "");
  const [to, setTo] = useState<ExtraKind | null>(change.kind === "extra" ? change.to ?? null : null);
  const [review, setReview] = useState<LogReviewed | null>(null), [anyway, setAnyway] = useState<ReadonlySet<number>>(new Set());
  const [error, setError] = useState(""), [pending, start] = useTransition();
  const reviewed = mark ?? (review?.reviewed ? { by: null } : undefined);
  const editing = change.kind === "fix" || (change.kind === "fixes" && !change.fixes), picks = useFixPicks(editing);
  const dirty = (change.kind === "fix" && JSON.stringify(fix) !== JSON.stringify(fixOf(change.row))) || Object.keys(bulk).length > 0 || (change.kind === "extra" && !change.to && to !== null) || (reason.trim() !== "" && !(change.kind === "void" && change.reason === reason));

  const shown = change.kind === "fix" ? fix : editing && change.kind === "fixes" ? { ...fixOf(change.rows[0]), ...bulk } : null;
  const line = change.kind === "fix" ? change.row.line : change.kind === "fixes" ? change.rows[0].line : null;
  const input: LogChange | null = change.kind === "fix" ? fix && { kind: "fix", id: change.row.id, fix, was: fixOf(change.row), anyway: [...anyway] }
    : change.kind === "fixes" ? { kind: "fixes", fixes: change.fixes ?? change.rows.map((r) => ({ id: r.id, fix: { ...fixOf(r), ...bulk }, was: fixOf(r) })), anyway: [...anyway] }
      : change.kind === "extra" ? to && { kind: "extra", ids: change.rows.map((r) => r.id), to, was: change.rows, anyway: [] }
      : change.kind === "void" ? { kind: "void", ids: change.ids, reason } : { kind: "restore", ids: change.ids, anyway: [...anyway] };
  // a row that meets one recorded already needs its own yes (REC-3)
  const undecided = review?.flags.filter((f) => !anyway.has(f.id)).length ?? 0;
  const needsReason = (change.kind === "void" || !!reviewed) && !reason.trim();

  const set = (part: Partial<LogFix>) => { setReview(null); setError(""); if (change.kind === "fixes") setBulk((b) => Object.fromEntries(Object.entries({ ...b, ...part }).filter(([, v]) => v !== "" && v !== null))); else setFix((f) => f && { ...f, ...part }); };
  const own = (f: keyof LogFix) => change.kind === "fixes" && !(f in bulk);

  const doReview = () => start(async () => {
    setError("");
    if (!input) return;
    const r = await reviewLog({ change: input }).catch(() => ({ ok: false as const, error: "What it moves could not be worked out: try again." }));
    if (r.ok) { setReview(r.data); setAnyway(new Set()); } else setError(r.error);
  });
  // a cell changed in its place, an undo, a put back: what to save is known, so what it moves comes at once
  const known = (change.kind === "fix" && !!change.preset) || (change.kind === "fixes" && !!change.fixes) || (change.kind === "void" && !!change.reason) || change.kind === "restore" || (change.kind === "extra" && !!change.to);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when it opens
  useEffect(() => { if (known) doReview(); }, []);
  // then the cursor goes on to Save, so a second Enter saves
  useEffect(() => { if (known && review && document.activeElement === form.current) form.current?.closest(".hd-dialog")?.querySelector<HTMLElement>("[data-go]")?.focus(); }, [known, review]);
  const links = useLinksAsk(dirty && "What is typed in the fix");
  const doSave = () => review && input && start(async () => {
    setError("");
    const r = await saveLog({ change: input, at: review.at, reason }).catch(() => ({ ok: false as const, code: undefined, error: NOT_REACHED }));
    if (r.ok) { onDone(savedAs(change, input)); onClose(); return; }
    setError(r.error);
    if (r.code === "stale") setReview(null);
  });
  const go = () => { if (pending || needsReason || !input) return; if (!review) doReview(); else if (!undecided) doSave(); };

  const pick = (field: FixField) => shown && line && (
    <Field label={FIELD_NAME[field]}><PickField field={field} fix={shown} line={line} picks={picks} own={own(field)} value={own(field) ? "" : shown[field]} onChange={(v) => set(field === "mo" ? { mo: v, ...moFill(picks, v) } : { [field]: v })} /></Field>
  );
  const fields = shown && (
    <>
      {change.kind === "fixes" && <p className="hd-muted">A field set here goes on every row; one left empty keeps each row&apos;s own.</p>}
      <div className="new-fix">
        <Field label="Quantity"><NumberInput value={own("qty") ? null : shown.qty} min={1} placeholder={own("qty") ? "Each row's own" : undefined} onChange={(v) => set({ qty: v })} /></Field>
        {pick("part")}{pick("machine")}{pick("stage")}{whole && <>{pick("mo")}
        <Field label="Shift"><Select placeholder={own("shift") ? "Each row's own" : undefined} options={SHIFT_PICKS} value={own("shift") ? "" : shown.shift} onChange={(e) => set({ shift: e.target.value })} /></Field>
        <Field label="Day"><DateInput label="Day" value={own("day") ? null : shown.day} onChange={(v) => set({ day: v ?? (change.kind === "fixes" ? "" : shown.day) })} /></Field>
        {pick("fg")}{pick("bom")}</>}
      </div>
      {!whole && <button type="button" className="new-link" onClick={() => setWhole(true)}>Its order, BoM, shift or day</button>}
    </>
  );
  const body = (
    <>{links}<form className="new-change" ref={form} tabIndex={-1} data-autofocus={known || undefined} onSubmit={(e) => { e.preventDefault(); go(); }}>
      {fields}
      {change.kind === "extra" && <Field label="Kind" hint="Its quantity and its day stay as the paper wrote them"><Select data-autofocus={!known || undefined} placeholder={`Now ${[...new Set(change.rows.map((r) => r.kind))].join(", ")}`} options={EXTRA_KINDS.map((k) => ({ value: k, label: k }))} value={to ?? ""} onChange={(e) => { setReview(null); setError(""); setTo(EXTRA_KINDS.find((k) => k === e.target.value) ?? null); }} /></Field>}
      {(change.kind !== "restore" || reviewed) && (
        <Field label={change.kind === "void" ? "Why is it voided?" : "Why?"} optional={!reviewed && change.kind !== "void"} hint={reviewed ? `Its photo was reviewed${reviewed.by ? ` by ${reviewed.by}` : ""}, so the reason is kept in the change history` : undefined}>
          <TextInput data-autofocus={(change.kind === "void" && !known) || undefined} value={reason} maxLength={300} placeholder={change.kind === "void" ? "A paper read twice, a wrong day" : "What was wrong"} onChange={(e) => { setReason(e.target.value); if (change.kind === "void") setReview(null); }} />
        </Field>
      )}
      {!!review?.flags.length && (
        <Notice tone="warning"><b>{editing ? "A row like it is recorded already" : "Recorded again since"}</b>
          {review.flags.map((f) => (
            <Checkbox key={f.id} label={<><b>{f.what}</b>: {f.why.join(", ")}. {editing ? "Save it all the same" : "Put it back all the same"}</>} checked={anyway.has(f.id)}
              onChange={(e) => { const on = e.target.checked; setAnyway((s) => { const n = new Set(s); if (on) n.add(f.id); else n.delete(f.id); return n; }); }} />
          ))}
        </Notice>
      )}
      {review && <Notice tone="info"><b>What it changes</b><MovedOrders moved={review.moved} /></Notice>}
      {error && <Notice tone="danger">{error}</Notice>}
      <button type="submit" hidden aria-hidden tabIndex={-1} />
    </form></>
  );
  const why = needsReason ? "Say why first" : undecided ? "Tick each row named above, or cancel" : undefined;
  const actions = (
    <>
      <Button onClick={onClose} disabled={pending}>Cancel</Button>
      <Button data-go variant={change.kind === "void" && review ? "danger" : "main"} busy={pending} disabled={!input || needsReason || undecided > 0} title={why} onClick={go}>{!review ? "See what it changes" : change.kind === "void" ? "Void" : change.kind === "restore" ? "Put back" : "Save"}</Button>
    </>
  );
  return { title: titleOf(change), body, actions, dirty, pending };
}

export function ChangeDialog(props: ChangeProps) {
  const c = useChange(props);
  return <Dialog open wide title={c.title} dirty={c.dirty} onClose={() => { if (!c.pending) props.onClose(); }} actions={c.actions}>{c.body}</Dialog>;
}

/** One row's fix over its photo (#1270): the cursor on the quantity, the list usable all along. `typed` says whether
 *  something is typed and not saved, which another row asks before it takes its place. */
export function FixBeside({ typed: typedRef, look, ...props }: ChangeProps & { typed: RefObject<boolean>; look?: ReactNode }) {
  const c = useChange({ ...props, brief: true }), box = useRef<HTMLDivElement>(null);
  useEffect(() => { typedRef.current = c.dirty; return () => { typedRef.current = false; }; }, [typedRef, c.dirty]);
  useEffect(() => { const el = box.current?.querySelector<HTMLInputElement>("input"); el?.focus({ preventScroll: true }); el?.select(); }, []);
  const row = props.change.kind === "fix" ? props.change.row : null;
  return (
    <section className="new-fix-panel" ref={box} aria-label={c.title}>
      {row && <header><b>{componentName(row.part) || "No part name"}</b> <span className="hd-muted">{[row.partsName || (row.partsNo && `Parts # ${row.partsNo}`), row.bom || row.fg].filter(Boolean).join(", ")}</span></header>}
      {look}
      {c.body}
      <div className="new-actions">{c.actions}</div>
    </section>
  );
}
