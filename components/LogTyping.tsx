"use client";

import { useEffect, useId, useRef, useState, useTransition, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Plus, X } from "lucide-react";
import { componentName } from "@/lib/domain/componentName";
import { HoverSelect } from "@/components/HoverSelect";
import { Modal, ModalActions, ModalSection } from "@/components/Modal";
import { MovedMos } from "@/components/MovedMos";
import { Button, Checkbox, IconButton } from "@/components/primitives";
import { reviewTyped, saveTyped } from "@/app/records/actions";
import { formatQty } from "@/lib/domain/format";
import type { ProductLine } from "@/lib/domain/lines";
import { SHIFT_NAMES } from "@/lib/tracking/intake";
import { blankTyped, typedEmpty, type TypedField, type TypedRow } from "@/lib/tracking/logTyping";
import { fixOptions, type FixPicks, type LogFix } from "@/lib/tracking/recordingLog";

// Production rows typed on the Log as in Excel (#941, Beda 16-12): the empty row at the table's foot takes a row, Enter
// in its Qty adds the next one (shift, stage and machine kept), Ctrl + D duplicates the rows picked, a paste from Excel
// adds its rows; then "Review and save" shows what moves (the engine's run) and the flagged rows, and Confirm records
// them as one recording, joined to the paper open beside the rows. A row naming a BoM and no MO goes on the BoM's
// orders in their turn (the engine's rule). The checks are the server's (lib/server/paperIntake.ts reviewTypedRows).

const SHIFTS = SHIFT_NAMES.map((s) => ({ value: s, label: s }));
const NO_PICKS: FixPicks = { stages: [], machines: [], orders: [], lineParts: { TR: [], LV: [], MB: [] }, bomParts: {} };

/** A typed row's line: its MO's, else its FG's / BoM's order's, else the Line filter's, else TR. */
function lineOf(r: TypedRow, picks: FixPicks | null, line: ProductLine | ""): ProductLine {
  const o = picks?.orders.find((x) => (r.mo && x.mo === r.mo) || (!r.mo && ((r.bom && x.bom === r.bom) || (r.fg && x.fg === r.fg))));
  return o?.line ?? (line || "TR");
}
const asFix = (r: TypedRow): LogFix => ({ day: r.date, shift: r.shift, stage: r.stage, machine: r.machine, fg: r.fg, part: r.part, qty: r.qty, mo: r.mo, bom: r.bom });

/** The rows being typed, drawn inside the Log's table body (its columns), and the empty row that starts one. */
export function TypedRows({ rows, set, picks, line, dated, day, records, onReview }: {
  /** Records' columns (#1257): Part over Parts #, FG, Machine over Stage; `shift` when the table shows it. */ records?: { shift: boolean; span: number };
  rows: TypedRow[]; day: string; set: (rows: TypedRow[]) => void; picks: FixPicks | null; line: ProductLine | ""; dated: boolean; onReview: () => void;
}) {
  const nextKey = () => Math.max(0, ...rows.map((r) => r.key)) + 1;
  const put = (key: number, f: TypedField, v: string) => set(rows.map((r) => {
    if (r.key !== key) return r;
    if (f === "qty") return { ...r, qty: v === "" ? null : Number(v) };
    if (f !== "mo") return { ...r, [f]: v };
    // an MO picked brings its FG and BOM (an order has one)
    const o = picks?.orders.find((x) => x.mo === v);
    return { ...r, mo: v, ...(o ? { fg: o.fg || r.fg, bom: o.bom || r.bom } : {}) };
  }));
  const add = (like?: TypedRow) => {
    const key = nextKey();
    set([...rows, blankTyped(key, like?.date ?? day, like ?? rows.at(-1))]);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`tr[data-typed="${key}"] [data-typed-first] button`)?.focus());
  };
  const keys = (r: TypedRow) => (e: ReactKeyboardEvent) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); onReview(); }
    else if (e.key === "Enter" && !e.defaultPrevented && (e.target as HTMLElement).getAttribute("aria-label") === "Qty" && rows.at(-1)?.key === r.key) { e.preventDefault(); add(r); }
  };
  const select = (r: TypedRow, f: Exclude<TypedField, "date" | "shift" | "partsNo" | "qty">, label: string) => (
    <HoverSelect hover={false} label={label} value={r[f]} options={fixOptions(picks ?? NO_PICKS, asFix(r), lineOf(r, picks, line))[f]} onChange={(v) => put(r.key, f, v)}
      display={(f === "part" ? componentName(r.part) : r[f]) || (f === "mo" ? "The engine picks" : picks ? "—" : "Loading…")} />
  );
  const pick = (r: TypedRow, f: Parameters<typeof select>[1], label: string, first = false) => <td data-typed-first={first ? "" : undefined}>{select(r, f, label)}</td>;
  const shiftOf = (r: TypedRow) => <HoverSelect hover={false} label="Shift" value={r.shift} options={SHIFTS} onChange={(v) => put(r.key, "shift", v)} display={r.shift || "—"} />;
  const partsNo = (r: TypedRow) => <input type="text" className="ctl cell-inline" aria-label="Parts #" placeholder="1, 3-5" value={r.partsNo} maxLength={60} onChange={(e) => put(r.key, "partsNo", e.target.value)} />;
  const qty = (r: TypedRow) => <input className="ctl cell-inline tabnum text-right" aria-label="Qty" type="number" inputMode="numeric" min={1} step={1} value={r.qty ?? ""} onChange={(e) => put(r.key, "qty", e.target.value)} title="Enter: the next row · Ctrl + Enter: review and save" />;
  const remove = (r: TypedRow) => <IconButton icon={X} label="Remove this typed row" onClick={() => set(rows.filter((x) => x.key !== r.key))} />;
  return (
    <>
      {rows.map((r) => records ? (
        <tr key={r.key} data-typed={r.key} className="row-typed" onKeyDown={keys(r)} data-own-click="">
          {dated && <td className="tabnum">{r.date}</td>}
          <td data-typed-first="">{select(r, "part", "Part")}{partsNo(r)}</td>
          {pick(r, "fg", "FG")}
          {records.shift && <td>{shiftOf(r)}</td>}
          <td>{select(r, "machine", "Machine")}{select(r, "stage", "Stage")}</td>
          <td>{qty(r)}</td>
          {pick(r, "mo", "MO")}
          <td>{remove(r)}</td>
        </tr>
      ) : (
        <tr key={r.key} data-typed={r.key} className="row-typed" onKeyDown={keys(r)} data-own-click="">
          {dated && <td className="tabnum">{r.date}</td>}
          <td>{shiftOf(r)}</td>
          {pick(r, "stage", "Stage", true)}
          {pick(r, "machine", "Machine")}
          {pick(r, "fg", "FG")}
          {pick(r, "part", "Part")}
          <td>{partsNo(r)}</td>
          <td>{qty(r)}</td>
          <td className="whitespace-nowrap">
            <span className="inline-flex items-center gap-1">
              {select(r, "mo", "MO")}
              {remove(r)}
            </span>
          </td>
        </tr>
      ))}
      <tr className="row-typed-new" data-own-click="">
        <td colSpan={records ? records.span : dated ? 10 : 9}>
          <span className="inline-flex flex-wrap items-center gap-2">
            <Button size="sm" variant="ghost" icon={Plus} onClick={() => add()}>New row</Button>
            <span className="text-muted text-sm">or paste rows from Excel (Shift, Stage, Machine, FG, Part, Parts #, Qty, MO) · Ctrl + D duplicates the rows picked</span>
            {rows.length > 0 && <Button className="ms-auto" size="sm" variant="primary" onClick={onReview}>Review and save {rows.length} row{rows.length === 1 ? "" : "s"}</Button>}
          </span>
        </td>
      </tr>
    </>
  );
}

type TypedReviewed = Extract<Awaited<ReturnType<typeof reviewTyped>>, { ok: true }>["data"];

/** The review of the rows typed (the MOs that move, each row's words, the flagged rows' ticks), then Confirm. */
export function TypedModal({ rows, into, onClose, onSaved }: { rows: TypedRow[]; into: number | null; onClose: () => void; onSaved: () => void }) {
  const [send] = useState(() => rows.filter((r) => !typedEmpty(r)).map((r) => ({ date: r.date, shift: r.shift, stage: r.stage, machine: r.machine, fg: r.fg, bom: r.bom, part: r.part, partsNo: r.partsNo, qty: r.qty, mo: r.mo })));
  const [review, setReview] = useState<TypedReviewed | null>(null);
  const [anyway, setAnyway] = useState<ReadonlySet<number>>(new Set());
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const formId = useId();
  const asked = useRef(false);
  const doReview = () => start(async () => {
    setError("");
    const r = await reviewTyped({ rows: send }).catch(() => ({ ok: false as const, error: "The review could not be made: try again." }));
    if (r.ok) { setReview(r.data); setAnyway(new Set()); } else setError(r.error);
  });
  // the first review runs once the modal is up (never during a render)
  useEffect(() => { if (asked.current) return; asked.current = true; if (send.length) doReview(); });
  const undecided = review?.flags.filter((f, i) => f && !anyway.has(i)).length ?? 0;
  const doSave = () => review && start(async () => {
    setError("");
    const r = await saveTyped({ rows: send, at: review.at, anyway: [...anyway], into }).catch(() => ({ ok: false as const, code: undefined, error: "Not saved: check your connection and try again." }));
    if (r.ok) { onSaved(); return; }
    setError(r.error);
    if (r.code === "stale") doReview();
  });
  const tick = (i: number, on: boolean) => setAnyway((s) => { const n = new Set(s); if (on) n.add(i); else n.delete(i); return n; });
  return (
    <Modal title={`Record ${send.length} typed row${send.length === 1 ? "" : "s"}`} busy={pending} onClose={onClose} width="max-w-2xl">
      <form id={formId} onSubmit={(e) => { e.preventDefault(); if (!review) doReview(); else if (!undecided) doSave(); }}>
        {into !== null && <p className="text-sm text-muted mb-2">They join the paper open beside the rows.</p>}
        {!send.length && <p className="text-sm">Every typed row is empty.</p>}
        {review && (
          <ModalSection title="The rows">
            <ul className="grid gap-2 text-sm">
              {send.map((r, i) => (
                <li key={i}>
                  <b>{r.date} {r.shift} · {formatQty(r.qty)} × {componentName(r.part) || "units"} · {r.stage}{r.machine ? ` · ${r.machine}` : ""}{r.mo ? ` · ${r.mo}` : r.bom || r.fg ? ` · ${r.bom || r.fg}` : ""}{r.partsNo ? ` · Parts # ${r.partsNo}` : ""}</b>
                  {review.notes[i]?.length > 0 && <span className="block text-muted">{review.notes[i].join(" · ")}</span>}
                  {review.flags[i] && (
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-warn-fg">{review.flags[i]!.why.join(" · ")}</span>
                      <Checkbox warn label="Record anyway" checked={anyway.has(i)} onChange={(e) => tick(i, e.target.checked)} />
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </ModalSection>
        )}
        {review && (
          <ModalSection title="What it changes" hint="The engine run with and without them, every MO whose figures move.">
            <MovedMos moved={review.moved} />
          </ModalSection>
        )}
      </form>
      {error && <p className="text-sm font-semibold text-bad-fg" role="alert">{error}</p>}
      <ModalActions>
        <Button variant="ghost" onClick={onClose} disabled={pending}>Cancel</Button>
        {review
          ? <Button type="submit" form={formId} variant="primary" busy={pending} busyLabel="Saving…" disabled={undecided > 0} title={undecided ? "Tick each flagged row, or Cancel" : undefined}>Confirm</Button>
          : <Button type="submit" form={formId} variant="primary" busy={pending} busyLabel="Checking…" disabled={!send.length}>Review</Button>}
      </ModalActions>
    </Modal>
  );
}
