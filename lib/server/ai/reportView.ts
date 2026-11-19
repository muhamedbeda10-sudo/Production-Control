import "server-only";
import type { User } from "@prisma/client";
import { REPORT_PERIOD_LABEL, reportKindOf, resolveReportPeriod, type ReportKind } from "@/lib/domain/aiReports";
import { aiActor } from "@/lib/domain/aiActor";
import type { FormPreview } from "@/lib/domain/formPreview";
import { hiddenTabsOf } from "@/lib/server/auth";
import { previewForm } from "./formPreview";
import { reportViewFor } from "./reports";
import { workbookBytes } from "./tools/sheets";
import { reportFileInput } from "./tools/reports";
import type { ToolCtx } from "./tools/types";

// A saved report shown as it looks (the Reports pane's View, and the report
// open beside the chat): a FORM drawn as its workbook is kept; an Excel
// report's file MADE for its period — the same file run_report makes, read
// with the person's rights, never kept — and drawn; a written report's
// layout, the shape the assistant writes it in. What can be undone, for the
// report's owner, rides with it.

export interface ReportView {
  name: string;
  kind: ReportKind;
  /** The person's own: theirs to change, and to undo. */
  mine: boolean;
  /** The written report's shape (a form's: how it is filled). */
  layout: string;
  /** Its sheets, as the pane names them, and the period it reads. */
  sheets: string[];
  period: string | null;
  /** The workbook drawn: the form, or the report's file made now — none for a written report. */
  preview: FormPreview | null;
  /** Why no file is drawn when one would be (nothing in the period, a screen closed to the person). */
  note: string | null;
  undoable: number;
  last: string | null;
}

/** A saved report as it looks, for a person who may run it — null when there is none for them. */
export async function reportView(user: User, id: number, o: { now: Date; todayISO: string; line?: ToolCtx["line"] }): Promise<ReportView | { error: string } | null> {
  const r = await reportViewFor(user.id, id);
  if (!r) return null;
  const kind = reportKindOf(r.spec);
  const period = r.spec.period ? resolveReportPeriod(r.spec.period, o.todayISO) : null;
  const base = {
    name: r.name, kind, mine: r.mine, layout: r.spec.layout ?? "",
    sheets: r.spec.sheets.map((s) => (typeof s.tab === "string" && s.tab.trim() ? s.tab.trim() : s.sheet)),
    period: period ? `${REPORT_PERIOD_LABEL[r.spec.period!]} (${period.from === period.to ? period.from : `${period.from} – ${period.to}`})` : null,
    undoable: r.undoable, last: r.last,
  };
  if (r.form) {
    const preview = await previewForm(r.form);
    return "error" in preview ? preview : { ...base, preview, note: null };
  }
  // an Excel report's file, made as run_report makes it — the person's own rights, less what the assistant is kept off
  if (kind === "file") {
    const ctx: ToolCtx = { user: aiActor(user), hidden: hiddenTabsOf(user), now: o.now, todayISO: o.todayISO, conversationId: null, automationId: null, ...(o.line ? { line: o.line } : {}) };
    const made = await workbookBytes(reportFileInput(r, period), ctx);
    if ("error" in made) return { ...base, preview: null, note: made.error };
    if ("empty" in made) return { ...base, preview: null, note: `Nothing to show for ${base.period ?? "its period"}: ${made.empty}` };
    const preview = await previewForm({ name: `${r.spec.fileName || r.name}.xlsx`, data: made.data });
    return "error" in preview ? { ...base, preview: null, note: preview.error } : { ...base, preview, note: null };
  }
  // a written report (with or without the screens' sheets saved beside it): its file is the report's own tables, made as it is written
  return { ...base, preview: null, note: kind === "format" ? "A format: the look of the Excel files made in it — it makes nothing by itself." : null };
}
