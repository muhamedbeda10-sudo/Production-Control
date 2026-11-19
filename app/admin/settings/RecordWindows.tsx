"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Clock, Plus, Trash2 } from "lucide-react";
import { Field, Note, SectionCard } from "@/components/primitives";
import { useConfirm } from "@/components/DataTable";
import { MAX_RECORD_WINDOWS, RECORD_DAYS, RECORD_DAY_LABEL, defaultRecordWindows, inClockOrder, recordWindowsError, uncoveredStretches, withNewWindow, type RecordDay, type RecordWindow } from "@/lib/domain/recordingSlot";
import { isShiftCode } from "@/lib/domain/shifts";
import { saveRecordWindows } from "./actions";

// Settings → Recording windows: which shift and day a production record
// counts on by the time it is typed (lib/domain/recordingSlot.ts). The day
// shift is recorded as it works and the night shift the next morning, so the
// plant starts with two windows — until 10:00 the night shift of the working
// day before, from 10:00 today's day shift — and cuts the day as it records.
// A change applies to what is recorded from then on; a record already on the
// Daily log keeps its day and shift, and an admin corrects it there.

const SHIFT_CHOICES = [["S9", "Day shift"], ["S11", "Night shift"]] as const;
/** The clock in half hours, as the factory writes it (24 h): a window starts on one and ends on the next — up to 24:00. */
const HALF_HOURS = Array.from({ length: 49 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);
const STARTS = HALF_HOURS.slice(0, -1);
const ENDS = HALF_HOURS.slice(1);
/** A time's choices: the half hours, and the time itself where it is kept off them. */
const choices = (list: readonly string[], value: string) => (list.includes(value) ? list : [...list, value].sort());
const same = (a: readonly RecordWindow[], b: readonly RecordWindow[]) => JSON.stringify(a) === JSON.stringify(b);

export function RecordWindows({ windows, isDefault }: { windows: RecordWindow[]; isDefault: boolean }) {
  const router = useRouter();
  const [rows, setRows] = useState(windows);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirm, confirmDialog] = useConfirm();

  const dirty = !same(rows, windows);
  const error = recordWindowsError(rows);
  const gaps = error ? [] : uncoveredStretches(rows);
  const set = (i: number, patch: Partial<RecordWindow>) => { setMsg(null); setRows((r) => r.map((w, j) => (j === i ? { ...w, ...patch } : w))); };

  /** A new window that fits: an uncovered stretch, or half of the longest window (withNewWindow). */
  function add() {
    setMsg(null);
    setRows(withNewWindow);
  }

  function send(fields: Record<string, string>, saved: string, after?: RecordWindow[]) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.set(k, v);
    setMsg(null);
    start(async () => {
      try {
        const r = await saveRecordWindows(fd);
        if (r.ok) {
          if (after) setRows(after);
          setMsg({ ok: true, text: saved });
          router.refresh();
        } else setMsg({ ok: false, text: r.error ?? "Failed to save." });
      } catch {
        setMsg({ ok: false, text: "The request failed — refresh the page and try again." });
      }
    });
  }

  return (
    <SectionCard
      icon={Clock}
      title="Recording windows"
      description="Which shift and day a production record counts on, by the time it is typed — on the Plan Tracker, the Floor pages, a machine card or through the assistant. The day shift is recorded as it works and the night shift the next morning."
      end={!isDefault ? (
        <button
          type="button" className="btn btn-sm btn-ghost" disabled={pending}
          onClick={async () => (await confirm({ title: "Put the recording windows back to the starting two?", body: "Until 10:00 a record counts on the night shift of the working day before; from 10:00 on, on today's day shift. Records already made keep their day and shift.", confirmLabel: "Reset" })) && send({ reset: "1" }, "Back to the starting windows.", defaultRecordWindows())}
        >
          Reset to default
        </button>
      ) : undefined}
    >
      <ul className="space-y-2" aria-label="Recording windows">
        {rows.map((w, i) => (
          <li key={i} className="flex flex-wrap items-end gap-x-3 gap-y-2 rounded-lg border bg-surface-2 px-3 py-2">
            <Field label="From">
              <select value={w.from} disabled={pending} onChange={(e) => set(i, { from: e.target.value })} className="ctl font-bold tabnum ltr">
                {choices(STARTS, w.from).map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </Field>
            <Field label="To" hint="24:00 is the end of the day">
              <select value={w.to} disabled={pending} onChange={(e) => set(i, { to: e.target.value })} className="ctl font-bold tabnum ltr">
                {choices(ENDS, w.to).map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </Field>
            <Field label="Counts on the">
              <select value={w.shift} disabled={pending} onChange={(e) => isShiftCode(e.target.value) && set(i, { shift: e.target.value })} className="ctl font-bold">
                {SHIFT_CHOICES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </Field>
            <Field label="Of">
              <select value={w.day} disabled={pending} onChange={(e) => set(i, { day: e.target.value as RecordDay })} className="ctl font-bold">
                {RECORD_DAYS.map((d) => <option key={d} value={d}>{RECORD_DAY_LABEL[d]}</option>)}
              </select>
            </Field>
            <button
              type="button" className="icon-btn icon-btn-danger ms-auto" disabled={pending || rows.length === 1}
              onClick={() => { setMsg(null); setRows((r) => r.filter((_, j) => j !== i)); }}
              title={rows.length === 1 ? "The last window stays" : "Remove this window"} aria-label={`Remove the window ${w.from} to ${w.to}`}
            >
              <Trash2 size={14} aria-hidden />
            </button>
          </li>
        ))}
      </ul>

      {/* what stops a save, and the hours left to the default, are said outright — not as a hint */}
      {error && <p className="text-xs font-semibold text-bad-fg mt-2" role="alert">{error}</p>}
      {!error && gaps.length > 0 && (
        <p className="text-xs text-muted mt-2">
          In no window: <b className="text-foreground tabnum">{gaps.map((g) => `${g.from}–${g.to}`).join(", ")}</b> — a record typed then counts on today’s day shift.
        </p>
      )}
      <p className="explain text-xs text-muted mt-2">The working day before steps back over a Friday or a holiday, unless the shift log has someone on that shift that day.</p>

      <div className="flex flex-wrap items-center gap-2 mt-3">
        <button type="button" className="btn btn-sm btn-secondary" disabled={pending || rows.length >= MAX_RECORD_WINDOWS} onClick={add}>
          <Plus size={13} aria-hidden /> Add a window
        </button>
        <button
          type="button" className="btn btn-sm btn-primary" disabled={pending || !dirty || !!error}
          onClick={() => send({ windows: JSON.stringify(rows) }, "Saved — what is recorded from now on follows these windows.", inClockOrder(rows))}
        >
          {pending ? "Saving…" : "Save windows"}
        </button>
        {dirty && <button type="button" className="btn btn-sm btn-ghost" disabled={pending} onClick={() => { setRows(windows); setMsg(null); }}>Undo changes</button>}
      </div>
      <Note msg={msg} className="mt-2" />
      <p className="text-xs text-muted mt-2">
        Applies to what is recorded from now on. A record already made keeps its day and shift — an admin changes either on the{" "}
        <Link href="/handover" className="text-brand-ink font-semibold hover:underline">Daily log</Link>.
      </p>
      {confirmDialog}
    </SectionCard>
  );
}
