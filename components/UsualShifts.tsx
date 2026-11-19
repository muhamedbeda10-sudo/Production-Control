"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeftRight, Moon, Sun, SunMoon, Users } from "lucide-react";
import { ATTENDANCE_ICON } from "@/components/icons";
import { WORKER_SECTIONS } from "@/lib/domain/workerSections";
import { Modal, ModalActions } from "@/components/Modal";
import { SearchBox } from "@/components/FilterControls";
import { EmptyState, Note } from "@/components/primitives";
import { SAVE_UNCONFIRMED } from "@/components/ui";
import { ATTENDANCE_LABEL, ATTENDANCE_TIME, SHIFT_CODES, otherShift, usualAttendance, type ShiftCode } from "@/lib/domain/shifts";
import { setUsualShifts } from "@/app/admin/workers/actions";

// The usual shifts, one list: who is on days and who on nights unless a day
// says otherwise. The shift log sets a day's not-set workers to it in one
// click; a swap for a single day is made on that day and leaves this alone.
// Crews change over together, so a whole section swaps with one button and
// everything is saved at once. Opened from the workers list and from the
// shift log's bar, by whoever keeps the workers list (workers.manage).

export interface UsualShiftWorker {
  id: number;
  empId: string;
  name: string;
  jobTitle?: string | null;
  /** The section he is listed under (a code of WORKER_SECTIONS); null when he has none. */
  section: string | null;
  usualShift: ShiftCode;
}

export function UsualShifts({ workers, onClose }: { workers: readonly UsualShiftWorker[]; onClose: () => void }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [q, setQ] = useState("");
  // only the ones changed here; the rest follow the list
  const [draft, setDraft] = useState<ReadonlyMap<number, ShiftCode>>(new Map());
  const shiftOf = (w: UsualShiftWorker) => draft.get(w.id) ?? w.usualShift;
  /** `to` gets the shift the worker stands on now — the last change, not the render's. */
  const setShift = (rows: readonly UsualShiftWorker[], to: (now: ShiftCode) => ShiftCode) =>
    setDraft((old) => {
      const next = new Map(old);
      for (const w of rows) {
        const shift = to(old.get(w.id) ?? w.usualShift);
        if (shift === w.usualShift) next.delete(w.id);
        else next.set(w.id, shift);
      }
      return next;
    });

  const needle = q.trim().toLowerCase();
  const groups = useMemo(() => {
    // the sections in shop-floor order, as the workers list has them; the ones in none last
    const sections: { code: string | null; label: string }[] = [...WORKER_SECTIONS, { code: null, label: "No section" }];
    const known = new Set<string | null>(sections.map((s) => s.code));
    return sections
      .map(({ code, label }) => ({
        label,
        rows: workers
          .filter((w) => (known.has(w.section) ? w.section : null) === code && (!needle || `${w.name} ${w.empId} ${w.jobTitle ?? ""} ${label}`.toLowerCase().includes(needle)))
          .sort((a, b) => a.name.localeCompare(b.name)),
      }))
      .filter((g) => g.rows.length > 0);
  }, [workers, needle]);
  const night = workers.filter((w) => shiftOf(w) === "S11").length;
  const changed = draft.size;

  function save() {
    if (pending || changed === 0) return;
    const fd = new FormData();
    fd.set("changes", JSON.stringify([...draft].map(([id, shift]) => ({ id, shift }))));
    setMsg(null);
    startTransition(async () => {
      try {
        const res = await setUsualShifts(fd);
        if (!res.ok) { setMsg({ ok: false, text: res.error ?? "Failed." }); return; }
        router.refresh();
        onClose();
      } catch { setMsg({ ok: false, text: SAVE_UNCONFIRMED }); }
    });
  }

  return (
    <Modal
      icon={SunMoon} tone="people" title="Usual shifts" width="max-w-5xl" focusField={false} busy={pending} onClose={onClose}
      sub="The shift each worker is on unless a day says otherwise — the shift log's “Usual” sets a day to it."
    >
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <SearchBox value={q} onChange={setQ} placeholder="Search name, badge or section…" />
        <span className="shift-tag shift-tag-day" title={`Usually on the day shift ${ATTENDANCE_TIME.day}`}><Sun size={12} aria-hidden />{workers.length - night}<span className="sr-only"> on days</span></span>
        <span className="shift-tag shift-tag-night" title={`Usually on the night shift ${ATTENDANCE_TIME.night}`}><Moon size={12} aria-hidden />{night}<span className="sr-only"> on nights</span></span>
      </div>

      {groups.length === 0 ? (
        <EmptyState
          icon={Users}
          title={workers.length === 0 ? "Nobody is registered yet" : "Nobody matches the search"}
          hint={workers.length === 0 ? "Add people in Tools → Production Workers and tick their sections." : "Clear the search to show everyone."}
        />
      ) : (
        <div className="grid gap-3 items-start grid-cols-[repeat(auto-fill,minmax(min(19rem,100%),1fr))]">
          {groups.map((g) => {
            const nights = g.rows.filter((w) => shiftOf(w) === "S11").length;
            return (
              <section key={g.label} className="col-card min-w-0" aria-label={g.label}>
                <div className="col-head">
                  <span className="truncate">{g.label}</span>
                  <span className="shift-tag shift-tag-day"><Sun size={12} aria-hidden />{g.rows.length - nights}</span>
                  <span className="shift-tag shift-tag-night"><Moon size={12} aria-hidden />{nights}</span>
                  <button
                    type="button" className="icon-btn ms-auto" disabled={pending}
                    title={`Swap ${g.label}: the day crew to nights, the night crew to days`} aria-label={`Swap day and night in ${g.label}`}
                    onClick={() => setShift(g.rows, otherShift)}
                  >
                    <ArrowLeftRight size={14} aria-hidden />
                  </button>
                </div>
                <ul className="divide-y">
                  {g.rows.map((w) => {
                    const shift = shiftOf(w);
                    return (
                      <li key={w.id} className={`flex items-center gap-2 px-3 py-1.5 ${draft.has(w.id) ? "bg-warn-bg/25" : ""}`}>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold" title={w.name}>{w.name}</span>
                          <span className="block truncate text-xs text-muted ltr tabnum">{w.empId}{w.jobTitle ? ` · ${w.jobTitle}` : ""}</span>
                        </span>
                        <div className="att shrink-0" role="group" aria-label={`${w.name}: usual shift`}>
                          {SHIFT_CODES.map((s) => {
                            const a = usualAttendance(s);
                            const Icon = ATTENDANCE_ICON[a];
                            return (
                              <button
                                key={s} type="button" data-att={a} aria-pressed={shift === s} disabled={pending}
                                title={`${ATTENDANCE_LABEL[a]} shift ${ATTENDANCE_TIME[a]}`}
                                onClick={() => setShift([w], () => s)}
                              >
                                <Icon size={14} aria-hidden />{ATTENDANCE_LABEL[a]}
                              </button>
                            );
                          })}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      <ModalActions start={<><span className="text-xs font-semibold text-muted tabnum">{changed === 0 ? "No changes" : `${changed} worker${changed === 1 ? "" : "s"} changed`}</span><Note msg={msg} /></>}>
        <button type="button" className="btn btn-sm btn-ghost" onClick={onClose} disabled={pending}>Close</button>
        <button type="button" className="btn btn-primary btn-sm" onClick={save} disabled={pending || changed === 0}>{pending ? "Saving…" : "Save"}</button>
      </ModalActions>
    </Modal>
  );
}
