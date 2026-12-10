"use client";

import { LiftedBar } from "@/components/LiftedBar";
import { CalendarDays } from "lucide-react";
import { createContext, useContext, useState, type ReactNode } from "react";
import { ShiftHistory } from "@/components/ShiftHistory";
import { Modal } from "@/components/Modal";
import type { RosterDept } from "@/lib/domain/shifts";
import type { RosterFilter } from "@/lib/domain/roster";
import type { ShiftHistoryDay } from "@/lib/server/shifts";
import { TableExport } from "@/components/TableExport";

/** The Shifts page's two views — the switch after its name in the top bar (?view=). */
export type WorkspaceTab = "attendance" | "downtime";

/** The workspace's one bar, for a pane's own controls: the open tab and the
 *  bar's slot. Outside a workspace there is none (the pane keeps its own bar). */
const BarSlot = createContext<{ tab: WorkspaceTab; el: HTMLElement | null } | null>(null);

/** Where `pane` puts its controls: `undefined` outside a workspace (render
 *  them in place), `null` while the slot is not there or the pane is not the
 *  open tab (render nothing), else the bar's slot (portal into it). */
export function useWorkspaceBar(pane: WorkspaceTab): HTMLElement | null | undefined {
  const ctx = useContext(BarSlot);
  if (!ctx) return undefined;
  return ctx.tab === pane ? ctx.el : null;
}

export function ShiftsWorkspace({ top, bar, attendance, downtime, history, dayISO, filter, editableDepts, today, initialView = "attendance" }: {
  /** Above the bar: the last days at a glance (ShiftDaysStrip). */
  top?: ReactNode;
  /** The page's filters — the line, the day, the section — first in its one bar. */
  bar?: ReactNode;
  editableDepts: RosterDept[];
  today: string;
  initialView?: WorkspaceTab;
  attendance: ReactNode;
  /** The day's machine stops. */
  downtime: ReactNode;
  history: readonly ShiftHistoryDay[];
  dayISO: string;
  filter: RosterFilter;
}) {
  const [tab, setTab] = useState<WorkspaceTab>(initialView);
  const [navigation, setNavigation] = useState({ dayISO, initialView });
  if (navigation.dayISO !== dayISO || navigation.initialView !== initialView) {
    setNavigation({ dayISO, initialView }); setTab(initialView);
  }
  // Remount cleared-day drafts only after refreshed server content arrives.
  const [reset, setReset] = useState<{ before: ReactNode; revision: number } | null>(null);
  const revision = reset ? reset.before === attendance ? reset.revision - 1 : reset.revision : 0;
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  // the recorded days: a popup from the attendance's bar
  const [historyOpen, setHistoryOpen] = useState(false);
  // the views are the switch after the page's name in the top bar (?view=, lib/domain/appNav):
  // the page has no tab strip of its own, only its one bar
  return (
    <section className="shifts-workspace rounded-xl border bg-surface shadow-sm print:border-0 print:shadow-none">
      {top}
      {/* one bar: the page's filters, then the open view's own controls */}
      <LiftedBar className="toolbar-row border-b no-print">
        {bar}
        <div ref={setSlot} className="contents" />
        {tab === "attendance" && (
          <button type="button" className="icon-btn icon-btn-md ms-auto" onClick={() => setHistoryOpen(true)} aria-haspopup="dialog" aria-label="Recorded days" title="Recorded days — every recorded day; open one. Attendance is fixed or voided on the Log">
            <CalendarDays size={16} aria-hidden />
          </button>
        )}
        <span className={tab === "attendance" ? "" : "ms-auto"}><TableExport /></span>
      </LiftedBar>
      <BarSlot.Provider value={{ tab, el: slot }}>
      {/* Keep both views mounted: switching to the stops must retain an unsaved roster. */}
      <section aria-label="Daily attendance" hidden={tab !== "attendance"} className="p-3 md:p-4 print:p-0"><div key={revision}>{attendance}</div></section>
      <section aria-label="Machine stops" hidden={tab !== "downtime"} className="p-3 md:p-4 no-print"><div key={revision}>{downtime}</div></section>
      </BarSlot.Provider>
      {historyOpen && (
        <Modal icon={CalendarDays} tone="people" title="Recorded days" onClose={() => setHistoryOpen(false)} width="max-w-5xl" focusField={false}>
          <ShiftHistory
            key={filter} history={history} dayISO={dayISO} filter={filter} editableDepts={editableDepts} today={today}
            onOpenDay={(view = "attendance") => { setHistoryOpen(false); setTab(view); }}
            onDeleted={(date) => { if (date === dayISO) setReset((r) => ({ before: attendance, revision: (r?.revision ?? 0) + 1 })); }}
          />
        </Modal>
      )}
    </section>
  );
}
