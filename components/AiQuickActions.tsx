"use client";

import { useId, useState } from "react";
import {
  AlertTriangle, ArrowLeftRight, Boxes, BarChart3, Bell, BookMarked, CalendarClock, ClipboardCheck, Database, FileBarChart, FileSpreadsheet, FlaskConical, Gauge, GraduationCap,
  Check, Hourglass, ListOrdered, PackagePlus, ScanLine, Sparkles, Sunrise, TimerOff, TrendingDown,
} from "lucide-react";
import { QUICK_PICK_MAX, QUICK_TEXT_MAX, quickDefaults, quickFieldsFor, type AiQuickAction, type AiQuickField, type AiQuickId } from "@/lib/domain/aiQuickActions";
import { Modal, ModalActions } from "@/components/Modal";
import { toneAt } from "@/lib/domain/tones";

// The assistant's tiles: what it can do, each in a colour of its own, coming
// in one after the other. A click opens the tile's form (or asks straight
// away) — the chat decides (components/AiChat).

export const QUICK_ICON: Record<AiQuickId, typeof Bell> = {
  report: FileBarChart,
  chart: BarChart3,
  excel: FileSpreadsheet,
  whatif: FlaskConical,
  deadline: CalendarClock,
  briefing: Sunrise,
  problems: AlertTriangle,
  why: TrendingDown,
  dispatch: ListOrdered,
  load: Gauge,
  bottleneck: Hourglass,
  rush: PackagePlus,
  late: TimerOff,
  release: ClipboardCheck,
  stock: Boxes,
  io: ArrowLeftRight,
  learn: GraduationCap,
  scan: ScanLine,
  automation: Bell,
  table: Database,
  saved: BookMarked,
};

export function AiQuickGrid({ actions, onPick, disabled = false, compact = false }: { actions: readonly AiQuickAction[]; onPick: (a: AiQuickAction) => void; disabled?: boolean; compact?: boolean }) {
  return (
    <div className={`ai-caps ${compact ? "ai-caps-compact" : ""}`}>
      {actions.map((a, i) => {
        const Icon = QUICK_ICON[a.id];
        return (
          <button key={a.id} type="button" className={`ai-cap ${toneAt(i)}`} onClick={() => onPick(a)} disabled={disabled} title={a.hint}>
            <span className="tone-tile ai-cap-icon" aria-hidden><Icon size={17} /></span>
            <span className="ai-cap-text">
              <span className="ai-cap-label">{a.label}</span>
              <span className="ai-cap-hint">{a.hint}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

// A tile's form, in the assistant's own popup: the tile's icon and line in
// the head, a short list of choices as the choices themselves (one click, all
// in view), a long one as a list, and a sentence in a box that grows — worded
// for what was picked (quickFieldsFor). It answers with each field's text by
// name, "" for one the choice hid; null when it is closed.

export function AiQuickForm({ action, onAnswer }: { action: AiQuickAction; onAnswer: (values: Record<string, string> | null) => void }) {
  const [values, setValues] = useState(() => quickDefaults(action.fields));
  const fields = quickFieldsFor(action.fields, values);
  const put = (name: string, value: string) => setValues((v) => ({ ...v, [name]: value }));
  const multiline = fields.some((f) => f.multiline);
  return (
    <Modal icon={QUICK_ICON[action.id]} tone="ai" title={action.label} sub={action.hint} onClose={() => onAnswer(null)} width="max-w-lg">
      <form
        className="ai-form"
        onSubmit={(e) => {
          e.preventDefault();
          // spaces alone pass the browser's check: emptied, the box is asked for again
          const blank = fields.find((f) => f.required && !(values[f.name] ?? "").trim());
          if (blank) {
            put(blank.name, "");
            e.currentTarget.querySelector<HTMLElement>(`[name="${blank.name}"]`)?.focus();
            return;
          }
          const shown = new Set(fields.map((f) => f.name));
          onAnswer(Object.fromEntries(action.fields.map((f) => [f.name, shown.has(f.name) ? (values[f.name] ?? "").trim() : ""])));
        }}
      >
        <div className="ai-form-fields">
          {fields.map((f) => <QuickField key={f.name} field={f} value={values[f.name] ?? ""} onChange={(v) => put(f.name, v)} />)}
        </div>
        <ModalActions start={multiline ? <span className="ai-form-keys"><kbd>Enter</kbd> sends <kbd>Shift</kbd>+<kbd>Enter</kbd> new line</span> : undefined}>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => onAnswer(null)}>Cancel</button>
          <button type="submit" className="btn btn-sm btn-ai"><Sparkles size={14} aria-hidden /> {action.confirmLabel ?? "Ask"}</button>
        </ModalActions>
      </form>
    </Modal>
  );
}

function QuickField({ field: f, value, onChange }: { field: AiQuickField; value: string; onChange: (v: string) => void }) {
  const options = f.options ?? [];
  const id = useId();
  const hintId = `${id}-hint`;
  if (f.type === "select" && options.length <= QUICK_PICK_MAX) {
    return (
      <fieldset className="ai-field ai-field-wide" aria-describedby={f.hint ? hintId : undefined}>
        <legend className="ai-field-label">{f.label}</legend>
        <div className={`ai-picks ai-picks-grid ${options.length === 3 ? "ai-picks-3" : ""}`}>
          {options.map((o) => {
            const on = o.value === value;
            return (
              <label key={o.value} className={`ai-pick ${on ? "ai-pick-on" : ""}`}>
                <input type="radio" name={f.name} value={o.value} className="sr-only" checked={on} onChange={() => onChange(o.value)} />
                <span className="ai-pick-mark" aria-hidden>{on && <Check size={11} strokeWidth={3} />}</span>
                {o.label}
              </label>
            );
          })}
        </div>
        {f.hint && <p id={hintId} className="ai-field-hint">{f.hint}</p>}
      </fieldset>
    );
  }
  const describedBy = f.hint ? hintId : undefined;
  return (
    <div className={`ai-field ${f.multiline ? "ai-field-wide" : ""}`}>
      <label htmlFor={id} className="ai-field-label">{f.label}</label>
      {f.type === "select" ? (
        <select id={id} name={f.name} value={value} onChange={(e) => onChange(e.target.value)} required={f.required} aria-describedby={describedBy} className="ctl w-full">
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      ) : f.multiline ? (
        <textarea
          id={id} name={f.name} value={value} onChange={(e) => onChange(e.target.value)} placeholder={f.placeholder} required={f.required}
          rows={2} maxLength={f.max ?? QUICK_TEXT_MAX} dir="auto" aria-describedby={describedBy} className="ctl ai-field-box w-full"
          // a chat's keys: Enter sends, Shift+Enter breaks the line
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            e.currentTarget.form?.requestSubmit();
          }}
        />
      ) : (
        <input
          id={id} name={f.name} type={f.type} value={value} onChange={(e) => onChange(e.target.value)} placeholder={f.placeholder} required={f.required}
          maxLength={f.type === "text" ? f.max ?? QUICK_TEXT_MAX : undefined} aria-describedby={describedBy}
          dir={f.type === "date" ? undefined : "auto"} className={`ctl w-full ${f.type === "date" ? "tabnum ltr" : ""}`}
        />
      )}
      {f.hint && <p id={hintId} className="ai-field-hint">{f.hint}</p>}
    </div>
  );
}
