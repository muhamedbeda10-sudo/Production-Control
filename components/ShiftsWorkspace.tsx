"use client";

import { LiftedBar, TopActions } from "@/components/LiftedBar";
import type { ReactNode } from "react";
import { TableExport } from "@/components/TableExport";

/** The Shifts page's two views — Log › Attendance and Log › Machine stops (?view=). */
export type WorkspaceTab = "attendance" | "downtime";

// The recorded days are the day picker's marks: no popup or strip of them (Beda 15-12, #836; the Log is rows only, #977).
export function ShiftsWorkspace({ bar, tools, attendance, downtime, view }: {
  /** The page's filters — the line, the day, the section — first in its one bar. */
  bar?: ReactNode;
  /** The open view's own controls, in the same bar after the filters (attendance: view or type a shift). */
  tools?: ReactNode;
  view: WorkspaceTab;
  attendance: ReactNode;
  /** The day's machine stops. */
  downtime: ReactNode;
}) {
  return (
    <section className="shifts-workspace rounded-xl border bg-surface shadow-sm print:border-0 print:shadow-none">
      {/* one bar: the page's filters, then the open view's own controls */}
      <LiftedBar className="toolbar-row border-b no-print">
        {bar}
        {tools}
        <TopActions><TableExport /></TopActions>
      </LiftedBar>
      {/* Keep both views mounted: switching to the stops must retain an unsaved roster. */}
      <section aria-label="Daily attendance" hidden={view !== "attendance"} className="p-3 md:p-4 print:p-0">{attendance}</section>
      <section aria-label="Machine stops" hidden={view !== "downtime"} className="p-3 md:p-4 no-print">{downtime}</section>
    </section>
  );
}
