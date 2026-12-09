"use client";

import { useRef, useState, useTransition } from "react";
import { CalendarPlus } from "lucide-react";
import { Modal, ModalActions } from "@/components/Modal";
import { confirmPlanUpload, reviewPlanUpload } from "@/app/tracker/planUploadActions";
import type { TxPlanReview } from "@/lib/server/tracking";

// "Upload plan" on the Plan Tracker (Beda 09-12 18:01, D219): the TX monthly plan file (MM-YYYY sheet) read and
// compared with the plan list; the review lists the new orders, the changed quantities and the orders whose figures
// move, and nothing is written before Confirm.

type Cell = string | number | boolean | null;
const txt = (v: Cell) => (v === null || v === "" ? "—" : String(v));
const short = (mo: string) => mo.replace(/^PF01\/MO\//, "");

function Section({ title, count, note, children }: { title: string; count: number; note?: string; children: React.ReactNode }) {
  if (!count) return null;
  return (
    <section className="overflow-x-auto rounded-lg border">
      <h3 className="bg-surface-2 px-3 py-2 text-sm font-bold">{title} ({count}){note && <span className="ms-2 text-xs font-normal text-muted">{note}</span>}</h3>
      <table className="w-full min-w-[560px] border-collapse text-center text-sm">{children}</table>
    </section>
  );
}

export function PlanUpload() {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [review, setReview] = useState<TxPlanReview | null>(null);
  const [error, setError] = useState<{ text: string; issues?: string[] } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const pick = useRef<HTMLInputElement>(null);

  const reset = () => { setFile(null); setReview(null); setError(null); setDone(null); if (pick.current) pick.current.value = ""; };
  const close = () => { if (!busy) { setOpen(false); reset(); } };
  const form = (extra: Record<string, string> = {}) => { const fd = new FormData(); if (file) fd.set("file", file); for (const [k, v] of Object.entries(extra)) fd.set(k, v); return fd; };

  function read() {
    setError(null);
    start(async () => {
      const r = await reviewPlanUpload(form());
      if (r.ok) setReview(r.review);
      else setError({ text: r.error, issues: r.issues });
    });
  }
  function confirm() {
    if (!review) return;
    setError(null);
    start(async () => {
      const r = await confirmPlanUpload(form({ at: String(review.at) }));
      if (!r.ok) {
        setError({ text: r.error });
        // the list moved under the review: show the file against the list as it is now
        if (r.stale) { const again = await reviewPlanUpload(form()); setReview(again.ok ? again.review : null); }
        return;
      }
      setReview(null);
      setDone(`${review.month}: ${r.added} new order${r.added === 1 ? "" : "s"}, ${r.changed} quantit${r.changed === 1 ? "y" : "ies"} changed — the Plan Tracker and the Dashboard count them now.`);
    });
  }

  const changes = review ? review.added.length + review.changed.filter((c) => c.set.length).length : 0;
  return (
    <>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(true)} title="Upload the transformer monthly plan file: review the changes, then confirm">
        <CalendarPlus size={15} aria-hidden /> Upload plan
      </button>
      {open && (
        <Modal title="Upload the TX monthly plan" sub="The planning file (sheet MM-YYYY, orders from row 3). Nothing changes before Confirm." icon={CalendarPlus} width="max-w-[min(1100px,96vw)]" busy={busy} focusField={false} onClose={close}>
          <div className="flex flex-col gap-3">
            {!review && !done && (
              <div className="flex flex-wrap items-center gap-3">
                <input ref={pick} type="file" accept=".xlsx,.xlsm,.xls" className="text-sm" disabled={busy} onChange={(e) => { setFile(e.target.files?.[0] ?? null); setError(null); }} aria-label="The plan file" />
                <button type="button" className="btn btn-primary btn-sm" onClick={read} disabled={!file || busy}>{busy ? "Reading…" : "Review"}</button>
              </div>
            )}
            {error && (
              <div role="alert" className="rounded-lg border border-bad-fg/40 bg-bad-bg p-3 text-sm text-bad-fg">
                <p className="font-semibold">{error.text}</p>
                {error.issues && <ul className="mt-1 list-disc ps-5">{error.issues.slice(0, 12).map((i) => <li key={i}>{i}</li>)}</ul>}
              </div>
            )}
            {done && <p role="status" className="rounded-lg border bg-ok-bg p-3 text-sm font-semibold text-ok-fg">{done}</p>}
            {review && (
              <>
                <p className="text-sm">
                  <b>{review.month}</b>: {review.units.mos[0]} orders / {review.units.qty[0]} units now → <b>{review.units.mos[1]} orders / {review.units.qty[1]} units</b> after Confirm.
                  {changes === 0 && <span className="ms-2 font-semibold text-ok-fg">The list already matches the file.</span>}
                </p>
                <Section title="New orders" count={review.added.length} note="'-' on the items the model does not have">
                  <thead className="bg-brand-fill text-xs text-white"><tr><th className="p-2">MO</th><th className="p-2">BoM</th><th className="p-2">Qty</th><th className="p-2">Not needed</th><th className="p-2">Remarks</th></tr></thead>
                  <tbody>{review.added.map((a) => (
                    <tr key={a.mo} className="border-t">
                      <td className="p-2 font-semibold">{short(a.mo)}</td><td className="p-2">{a.bom}</td><td className="p-2 tabnum">{a.qty}</td>
                      <td className="p-2 text-xs">{a.unknownBom ? <span className="font-semibold text-warn-fg">BoM not known: every component counted</span> : a.marked.join(", ") || "—"}</td>
                      <td className="p-2 text-xs">{a.remark || "—"}</td>
                    </tr>))}</tbody>
                </Section>
                <Section title="Changed quantities" count={review.changed.filter((c) => c.set.length).length}>
                  <thead className="bg-brand-fill text-xs text-white"><tr><th className="p-2">MO</th><th className="p-2">Change</th></tr></thead>
                  <tbody>{review.changed.filter((c) => c.set.length).map((c) => (
                    <tr key={c.mo} className="border-t"><td className="p-2 font-semibold">{short(c.mo)}</td><td className="p-2">{c.set.map((s) => `${s.field}: ${txt(s.was)} → ${txt(s.now)}`).join(" · ")}</td></tr>))}</tbody>
                </Section>
                <Section title="Orders whose figures move" count={review.moved.length} note="production goes to the oldest open order of the BoM">
                  <thead className="bg-brand-fill text-xs text-white"><tr><th className="p-2">MO</th><th className="p-2">Month</th><th className="p-2">Done now</th><th className="p-2">Done after</th><th className="p-2">Status after</th></tr></thead>
                  <tbody>{review.moved.map((m) => (
                    <tr key={m.mo} className="border-t"><td className="p-2 font-semibold">{short(m.mo)}</td><td className="p-2">{m.month}</td><td className="p-2 tabnum">{m.was ? `${m.was.done} (${m.was.status})` : "new"}</td><td className="p-2 tabnum font-semibold">{m.now.done}</td><td className="p-2">{m.now.status}</td></tr>))}</tbody>
                </Section>
                <Section title="Differences not applied" count={review.changed.filter((c) => c.kept.length).length} note="they change the order's model: change them by hand if right">
                  <thead className="bg-brand-fill text-xs text-white"><tr><th className="p-2">MO</th><th className="p-2">List → file</th></tr></thead>
                  <tbody>{review.changed.filter((c) => c.kept.length).map((c) => (
                    <tr key={c.mo} className="border-t"><td className="p-2 font-semibold">{short(c.mo)}</td><td className="p-2">{c.kept.map((s) => `${s.field}: ${txt(s.was)} → ${txt(s.now)}`).join(" · ")}</td></tr>))}</tbody>
                </Section>
                <Section title="In the list, not in the file" count={review.notInFile.length} note="left as they are">
                  <thead className="bg-brand-fill text-xs text-white"><tr><th className="p-2">MO</th><th className="p-2">Qty</th></tr></thead>
                  <tbody>{review.notInFile.map((m) => <tr key={m.mo} className="border-t"><td className="p-2 font-semibold">{short(m.mo)}</td><td className="p-2 tabnum">{txt(m.qty)}</td></tr>)}</tbody>
                </Section>
                <Section title="Kept under another month" count={review.otherMonth.length} note="the list has them once, under their month">
                  <thead className="bg-brand-fill text-xs text-white"><tr><th className="p-2">MO</th><th className="p-2">Month in the list</th></tr></thead>
                  <tbody>{review.otherMonth.map((m) => <tr key={m.mo} className="border-t"><td className="p-2 font-semibold">{short(m.mo)}</td><td className="p-2">{m.month}</td></tr>)}</tbody>
                </Section>
              </>
            )}
          </div>
          <ModalActions>
            <button type="button" className="btn btn-ghost" onClick={close} disabled={busy}>{review ? "Cancel" : "Close"}</button>
            {(review || done) && <button type="button" className="btn btn-ghost" onClick={reset} disabled={busy}>Another file</button>}
            {review && changes > 0 && <button type="button" className="btn btn-primary" onClick={confirm} disabled={busy}>{busy ? "Saving…" : `Confirm ${changes} change${changes === 1 ? "" : "s"}`}</button>}
          </ModalActions>
        </Modal>
      )}
    </>
  );
}
