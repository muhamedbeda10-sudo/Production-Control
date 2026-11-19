"use client";

import { useState, useTransition } from "react";
import { CalendarClock, ChevronDown, ClipboardList, Copy, Download, Eye, FileSpreadsheet, FileText, Files, Lightbulb, Palette, Pencil, Play, Plus, Share2, Sparkles, Trash2, Wand2, type LucideIcon } from "lucide-react";
import { EmptyState, Note } from "@/components/primitives";
import { Modal, ModalActions, ModalSection } from "@/components/Modal";
import { useConfirm } from "@/components/DataTable";
import { IconTag } from "@/components/Badge";
import { AiReportPreview } from "@/components/AiReportPreview";
import { copyReport, deleteReport, keepReportIdea, saveReportHead, setReportShared } from "@/app/ai/reports/actions";
import type { ReportsData } from "@/lib/server/ai/reports";
import { REPORT_KIND_LABEL, REPORT_LIMITS, REPORT_PERIODS, REPORT_PERIOD_LABEL, type AiReportDetail, type ReportKind } from "@/lib/domain/aiReports";
import { SAVE_FORM_QUESTION, SUGGEST_REPORTS_QUESTION, editReportQuestion, runReportQuestion, scheduleReportQuestion, tailorIdeaQuestion } from "@/lib/domain/aiQuickActions";
import { reportFormHref } from "@/lib/domain/links";
import { REPORT_IDEA_GROUPS, type ReportIdeaView } from "@/lib/domain/reportIdeas";
import { formatDateTime } from "@/lib/domain/format";

// The saved reports and formats, each a card: what it makes, the period it
// reads, its sheets and its layout — run, changed through the assistant
// (which reads it whole and rewrites only what was asked), renamed, shared
// by an admin, copied or deleted. Under them, the ready-made reports the
// person is offered: kept as their own in one click, or tailored first. A
// report that keeps a form — the person's own workbook, filled in on every
// run — sits in a section of its own, Forms, its card naming the workbook.
// View draws any report as it looks (components/AiReportPreview.tsx): a form,
// an Excel report's file made for its period, a written report's layout; and
// Change with AI opens the person's own report beside the chat, where the
// assistant changes it in front of them (components/AiReportStudio.tsx). Add a form
// starts one in the chat, where the workbook is attached, and Schedule asks
// for an automation that runs the report by itself. What
// a report makes is the assistant's to change, so every button that needs it
// puts its question in the chat's box for the person to send.

const KIND: Record<ReportKind, { icon: LucideIcon; tile: string }> = {
  file: { icon: FileSpreadsheet, tile: "bg-ok-bg text-ok-fg" },
  written: { icon: FileText, tile: "bg-info-bg text-info-fg" },
  both: { icon: Files, tile: "bg-ok-bg text-ok-fg" },
  format: { icon: Palette, tile: "bg-warn-bg text-warn-fg" },
  form: { icon: ClipboardList, tile: "bg-brand-light text-brand-ink" },
};

const GRID = "grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(min(100%,21rem),1fr))]";
export const FAILED = { ok: false as const, error: "The request failed — try again." };
type Result = { ok: true } | { ok: false; error: string };
export const fdOf = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
};

function KindTile({ kind }: { kind: ReportKind }) {
  const k = KIND[kind];
  return (
    <span className={`w-9 h-9 rounded-lg grid place-items-center shrink-0 ${k.tile}`} title={REPORT_KIND_LABEL[kind]} role="img" aria-label={REPORT_KIND_LABEL[kind]}>
      <k.icon size={17} aria-hidden />
    </span>
  );
}

const periodText = (p: AiReportDetail["period"] | ReportIdeaView["period"]) => (p ? REPORT_PERIOD_LABEL[p] : null);

/** A report's name, what it is for and the period it reads. */
function HeadForm({ report, onClose, onSaved }: { report: AiReportDetail; onClose: () => void; onSaved: () => void }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    fd.set("id", String(report.id));
    setErr(null);
    start(async () => {
      const r = await saveReportHead(fd).catch(() => FAILED);
      if (r.ok) {
        onSaved();
        onClose();
      } else setErr(r.error);
    });
  };
  return (
    <Modal icon={KIND[report.kind].icon} tone="ai" title={`Report #${report.id}`} sub={REPORT_KIND_LABEL[report.kind]} onClose={onClose} busy={pending} width="max-w-lg">
      <form className="space-y-3" onSubmit={submit}>
        <ModalSection title="The report" hint="What it makes — its sheets, its layout, its look — is changed by asking the assistant.">
          <label className="block">
            <span className="field-label">Name</span>
            <input name="name" defaultValue={report.name} maxLength={REPORT_LIMITS.name} required className="ctl w-full" disabled={pending} dir="auto" />
          </label>
          <label className="block">
            <span className="field-label">What it is for</span>
            <textarea name="about" defaultValue={report.about} maxLength={REPORT_LIMITS.about} rows={2} className="ctl w-full" disabled={pending} dir="auto" />
          </label>
          {report.kind !== "format" && (
            <label className="block">
              <span className="field-label">Period</span>
              <select name="period" defaultValue={report.period ?? ""} className="ctl w-full" disabled={pending}>
                <option value="">{report.kind === "form" ? "The day it runs" : "As each sheet fixes it"}</option>
                {REPORT_PERIODS.map((p) => <option key={p} value={p}>{REPORT_PERIOD_LABEL[p]}</option>)}
              </select>
            </label>
          )}
        </ModalSection>
        <ModalActions start={err && <span className="text-sm font-semibold text-bad-fg" role="alert">{err}</span>}>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onClose} disabled={pending}>Cancel</button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={pending}>{pending ? "Saving…" : "Save"}</button>
        </ModalActions>
      </form>
    </Modal>
  );
}

function ReportCard({ report, canShare, canKeep, canAutomate, onAsk, onWork, onChanged }: { report: AiReportDetail; canShare: boolean; canKeep: boolean; canAutomate: boolean; onAsk: (q: string) => void; onWork?: (r: { id: number; name: string; form: string | null }) => void; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [viewing, setViewing] = useState(false);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirm, dialog] = useConfirm();
  const format = report.kind === "format";
  const act = (fn: (fd: FormData) => Promise<Result>, fields: Record<string, string>, done: string) => {
    setMsg(null);
    start(async () => {
      const r = await fn(fdOf({ id: String(report.id), ...fields })).catch(() => FAILED);
      setMsg(r.ok ? { ok: true, text: done } : { ok: false, text: r.error });
      if (r.ok) onChanged();
    });
  };
  const remove = async () => {
    const body = report.form
      ? `Its form, ${report.form}, is deleted with it, and the assistant stops filling it in. The copies it filled stay in your chats.`
      : "The assistant stops making it by this name. The files it made stay in your chats.";
    if (!(await confirm({ title: `Delete "${report.name}"?`, body, confirmLabel: "Delete", danger: true }))) return;
    setViewing(false);
    act(deleteReport, {}, "Deleted.");
  };
  // the person's own report is changed with the assistant in front of them: open beside the chat (a format makes nothing to look at)
  const work = report.mine && !format && onWork ? () => { setViewing(false); onWork({ id: report.id, name: report.name, form: report.form }); } : undefined;
  const period = periodText(report.period);
  const more = !!(report.layout || report.instruction || report.form || report.sheets.length > 0);
  const detailsId = `report-${report.id}-details`;
  // a report run by itself: an automation, asked for in the chat — a format makes nothing by itself
  const schedule = canAutomate && !format && (
    <button type="button" className="icon-btn" disabled={pending} onClick={() => onAsk(scheduleReportQuestion(report))} aria-label={`Run ${report.name} on a schedule`} title="Run it on a schedule">
      <CalendarClock size={14} aria-hidden />
    </button>
  );

  return (
    <li className="rounded-xl border bg-surface px-3 py-3 flex flex-col gap-2">
      {dialog}
      {editing && <HeadForm report={report} onClose={() => setEditing(false)} onSaved={onChanged} />}
      {viewing && <AiReportPreview report={{ id: report.id, name: report.name, form: report.form }} onClose={() => setViewing(false)} onDelete={report.mine ? remove : undefined} onWork={work} />}
      <div className="flex items-start gap-3">
        <KindTile kind={report.kind} />
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-sm font-bold break-words min-w-0" dir="auto">{report.name}</span>
            {report.shared && <IconTag kind="shared" />}
            <span className="text-[11px] text-muted tabnum">#{report.id}</span>
          </div>
          {report.form && <p className="text-[13px] font-semibold break-all mt-0.5" dir="auto">{report.form}</p>}
          {report.about && <p className="text-[13px] text-muted mt-0.5" dir="auto">{report.about}</p>}
          <p className="text-[11px] text-muted mt-1">
            {[REPORT_KIND_LABEL[report.kind], period, report.mine ? null : report.ownerName, formatDateTime(report.updatedAt)].filter(Boolean).join(" · ")}
          </p>
        </div>
        {more && (
          <button type="button" className="icon-btn shrink-0" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls={open ? detailsId : undefined} aria-label={`What ${report.name} keeps`} title="What it keeps">
            <ChevronDown size={15} className={`transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
          </button>
        )}
      </div>
      {open && (
        <div id={detailsId} className="border-t pt-2 space-y-2 text-sm">
          {report.form && (
            <div>
              <p className="filter-label mb-1">The form it fills in</p>
              <a className="inline-flex items-center gap-1 break-all font-semibold text-brand-ink underline underline-offset-2" href={reportFormHref(report.id)} download={report.form}>
                <Download size={13} aria-hidden /> {report.form}
              </a>
            </div>
          )}
          {report.sheets.length > 0 && (
            <div>
              <p className="filter-label mb-1">Sheets of the file</p>
              <p dir="auto">{report.sheets.join(" · ")}</p>
            </div>
          )}
          {report.layout && (
            <div>
              <p className="filter-label mb-1">{report.form ? "How it is filled" : "Layout of the written report"}</p>
              <p className="whitespace-pre-wrap break-words" dir="auto">{report.layout}</p>
            </div>
          )}
          {report.instruction && (
            <div>
              <p className="filter-label mb-1">What the assistant writes with it</p>
              <p className="whitespace-pre-wrap break-words" dir="auto">{report.instruction}</p>
            </div>
          )}
          {report.look && <p className="text-xs text-muted">Its file is made in the look of a model workbook.</p>}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1.5 mt-auto pt-1">
        <button type="button" className="btn btn-sm btn-primary" disabled={pending} onClick={() => onAsk(runReportQuestion(report))}>
          {format ? <Palette size={14} aria-hidden /> : <Play size={14} aria-hidden />} {format ? "Use" : "Run"}
        </button>
        {!format && <button type="button" className="btn btn-sm btn-secondary" disabled={pending} onClick={() => setViewing(true)} aria-label={`View ${report.form ? `the form ${report.form}` : report.name}`} title="See it as it looks"><Eye size={14} aria-hidden /> View</button>}
        {report.mine ? (
          <>
            <button type="button" className="btn btn-sm btn-secondary" disabled={pending} onClick={work ?? (() => onAsk(editReportQuestion(report)))} title={work ? "Open it beside the chat and change it with the assistant" : undefined}><Wand2 size={14} aria-hidden /> Change with AI</button>
            {schedule}
            <button type="button" className="icon-btn" disabled={pending} onClick={() => setEditing(true)} aria-label={`Rename ${report.name}`} title="Name, description and period"><Pencil size={14} aria-hidden /></button>
            {(canShare || report.shared) && (
              <button
                type="button" className={`icon-btn ${report.shared ? "icon-btn-on" : ""}`} disabled={pending} aria-pressed={report.shared}
                onClick={() => act(setReportShared, { shared: report.shared ? "false" : "true" }, report.shared ? "Yours alone again." : "Shared with everyone.")}
                aria-label={`Share ${report.name} with everyone`} title={report.shared ? "Shared with everyone — stop sharing" : "Share with everyone"}
              >
                <Share2 size={14} aria-hidden />
              </button>
            )}
            <button type="button" className="icon-btn icon-btn-danger ms-auto" disabled={pending} onClick={remove} aria-label={`Delete ${report.name}`} title="Delete"><Trash2 size={14} aria-hidden /></button>
          </>
        ) : (
          <>
            {canKeep && <button type="button" className="btn btn-sm btn-secondary" disabled={pending} onClick={() => act(copyReport, {}, "Copied — the copy is yours to change.")}><Copy size={14} aria-hidden /> Keep a copy</button>}
            {schedule}
          </>
        )}
      </div>
      <Note msg={msg} />
    </li>
  );
}

function IdeaCard({ idea, canKeep, onAsk, onChanged }: { idea: ReportIdeaView; canKeep: boolean; onAsk: (q: string) => void; onChanged: () => void }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const keep = () => {
    setErr(null);
    start(async () => {
      const r = await keepReportIdea(fdOf({ key: idea.key })).catch(() => FAILED);
      if (r.ok) onChanged();
      else setErr(r.error);
    });
  };
  return (
    <li className="rounded-xl border border-dashed bg-surface px-3 py-3 flex flex-col gap-2">
      <div className="flex items-start gap-3">
        <KindTile kind={idea.kind} />
        <div className="flex-1 min-w-0">
          <span className="text-sm font-bold">{idea.name}</span>
          <p className="text-[13px] text-muted mt-0.5">{idea.about}</p>
          <p className="text-[11px] text-muted mt-1">{[REPORT_KIND_LABEL[idea.kind], periodText(idea.period), idea.sheets.length > 0 ? idea.sheets.join(", ") : null].filter(Boolean).join(" · ")}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 mt-auto pt-1">
        <button type="button" className="btn btn-sm btn-secondary" disabled={pending || !canKeep} onClick={keep}><Plus size={14} aria-hidden /> {pending ? "Keeping…" : "Keep"}</button>
        <button type="button" className="btn btn-sm btn-ghost" disabled={pending} onClick={() => onAsk(tailorIdeaQuestion(idea))}><Wand2 size={14} aria-hidden /> Tailor with AI</button>
      </div>
      <Note msg={err ? { ok: false, text: err } : null} />
    </li>
  );
}

export function AiReportsView({ data, canAutomate = false, onAsk, onWork, onChanged }: { data: ReportsData; /** The person may make automations: a report can be put on a schedule. */ canAutomate?: boolean; /** Put a question in the chat's box, in a new chat. */ onAsk: (question: string) => void; /** Open one of the person's own reports beside the chat, to change it with the assistant. */ onWork?: (r: { id: number; name: string; form: string | null }) => void; onChanged: () => void }) {
  const { reports, ideas, canShare, left, formsLeft } = data;
  // a report that keeps a form is listed with the forms, whoever it is — the rest by whose they are
  const forms = reports.filter((r) => r.form);
  const mine = reports.filter((r) => r.mine && !r.form);
  const others = reports.filter((r) => !r.mine && !r.form);
  const own = reports.filter((r) => r.mine).length;
  const shared = reports.length - own;
  const canKeep = left > 0;
  const addForm = <button type="button" className="btn btn-secondary btn-sm" disabled={formsLeft === 0} onClick={() => onAsk(SAVE_FORM_QUESTION)}><ClipboardList size={14} aria-hidden /> Add a form</button>;
  const card = (r: AiReportDetail) => <ReportCard key={r.id} report={r} canShare={canShare} canKeep={canKeep} canAutomate={canAutomate} onAsk={onAsk} onWork={onWork} onChanged={onChanged} />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-xs text-muted">
          {own} saved report{own === 1 ? "" : "s"} and format{own === 1 ? "" : "s"} of your own{shared > 0 ? `, ${shared} shared with everyone` : ""}.
          {" "}Save one by telling the assistant “save this format” under a report you like.
        </p>
        <span className="ms-auto inline-flex flex-wrap gap-1.5">
          {addForm}
          <button type="button" className="btn btn-primary btn-sm" onClick={() => onAsk(SUGGEST_REPORTS_QUESTION)}><Sparkles size={14} aria-hidden /> Suggest reports for me</button>
        </span>
      </div>
      {!canKeep && <p className="text-sm font-semibold text-warn-fg">That is {REPORT_LIMITS.perUser} saved reports — delete one to keep another.</p>}
      {canKeep && formsLeft === 0 && <p className="text-sm font-semibold text-warn-fg">That is {REPORT_LIMITS.forms} saved forms — delete one to keep another.</p>}

      {reports.length === 0 ? (
        <div className="rounded-xl border border-dashed">
          <EmptyState
            icon={FileText}
            title="No saved reports yet"
            hint="Ask the assistant for a report, shape it until it reads right, then say “save this format” — it is made the same way every time after. Or keep a ready-made one below."
          />
        </div>
      ) : (
        <>
          {mine.length > 0 && (
            <section className="space-y-2">
              <h2 className="flex items-center gap-2">Yours <span className="tabnum font-semibold">{mine.length}</span></h2>
              <ul className={GRID}>{mine.map(card)}</ul>
            </section>
          )}
          {others.length > 0 && (
            <section className="space-y-2">
              <h2 className="flex items-center gap-2">Shared with everyone <span className="tabnum font-semibold">{others.length}</span></h2>
              <ul className={GRID}>{others.map(card)}</ul>
            </section>
          )}
        </>
      )}

      <section className="space-y-2">
        <h2 className="flex items-center gap-2"><ClipboardList size={15} aria-hidden /> Forms <span className="tabnum font-semibold">{forms.length}</span></h2>
        {forms.length === 0 ? (
          <div className="rounded-xl border border-dashed">
            <EmptyState
              compact
              icon={ClipboardList}
              title="No forms yet"
              hint="A form is an Excel workbook of your own that the assistant fills in whenever you ask. Add a form, attach the workbook in the chat, and it is kept here — to look at, download or delete."
              action={addForm}
            />
          </div>
        ) : (
          <ul className={GRID}>{forms.map(card)}</ul>
        )}
      </section>

      {ideas.length > 0 && (
        <section className="space-y-2">
          <h2 className="flex items-center gap-2"><Lightbulb size={15} aria-hidden /> Ready-made <span className="tabnum font-semibold">{ideas.length}</span></h2>
          {REPORT_IDEA_GROUPS.map((g) => {
            const list = ideas.filter((i) => i.group === g);
            if (list.length === 0) return null;
            return (
              <div key={g} className="space-y-1.5">
                <h3 className="filter-label">{g}</h3>
                <ul className={GRID}>{list.map((i) => <IdeaCard key={i.key} idea={i} canKeep={canKeep} onAsk={onAsk} onChanged={onChanged} />)}</ul>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}
