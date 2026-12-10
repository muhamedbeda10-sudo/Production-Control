"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { CircleHelp, PenLine, TriangleAlert, type LucideIcon } from "lucide-react";
import { Modal, type ModalTone } from "@/components/Modal";

// The app's own dialogs in place of the browser's confirm() and prompt():
// each names what changes, and the safe answer holds the focus.

// ---- confirmation that names what changes ----

export interface ConfirmRequest {
  title: string;
  /** What is about to happen, in a sentence. */
  body?: ReactNode;
  /** Exactly which records change — one line each. */
  items?: string[];
  confirmLabel: string;
  danger?: boolean;
}

/** `const [confirm, dialog] = useConfirm()` — render `dialog`, then
 *  `if (!(await confirm({...}))) return;` where window.confirm was. */
export function useConfirm(): [(req: ConfirmRequest) => Promise<boolean>, ReactNode] {
  const [pending, setPending] = useState<{ req: ConfirmRequest; resolve: (ok: boolean) => void } | null>(null);
  const ask = (req: ConfirmRequest) => new Promise<boolean>((resolve) => setPending({ req, resolve }));
  const answer = (ok: boolean) => { pending?.resolve(ok); setPending(null); };
  return [ask, pending ? <ConfirmDialog {...pending.req} onAnswer={answer} /> : null];
}

const LIST_MAX = 12;

export function ConfirmDialog({ title, body, items, confirmLabel, danger = false, onAnswer }: ConfirmRequest & { onAnswer: (ok: boolean) => void }) {
  const cancel = useRef<HTMLButtonElement>(null);
  // the safe answer holds the focus: Enter on a destructive dialog cancels
  useEffect(() => { cancel.current?.focus(); }, []);
  const shown = items?.slice(0, LIST_MAX) ?? [];
  const more = (items?.length ?? 0) - shown.length;
  return (
    <Modal title={title} icon={danger ? TriangleAlert : CircleHelp} tone={danger ? "danger" : "brand"} onClose={() => onAnswer(false)} width="max-w-lg">
      {body && <div className="text-sm">{body}</div>}
      {shown.length > 0 && (
        <ul className="mt-2 max-h-56 overflow-y-auto rounded-md border bg-surface-2 px-3 py-2 text-sm ltr tabnum space-y-0.5">
          {shown.map((s, i) => <li key={i} className="break-words">{s}</li>)}
          {more > 0 && <li className="text-muted">and {more} more</li>}
        </ul>
      )}
      <div className="modal-actions">
        <button ref={cancel} type="button" className="btn btn-sm btn-ghost" onClick={() => onAnswer(false)}>Cancel</button>
        <button type="button" className={`btn btn-sm ${danger ? "btn-danger-solid" : "btn-primary"}`} onClick={() => onAnswer(true)}>{confirmLabel}</button>
      </div>
    </Modal>
  );
}

// ---- a short form in a dialog, where window.prompt was ----

export interface AskField {
  name: string;
  label: string;
  type: "text" | "number" | "date" | "select";
  defaultValue?: string;
  placeholder?: string;
  hint?: string;
  required?: boolean;
  min?: string;
  max?: string;
  step?: string;
  options?: { value: string; label: string }[];
}
export interface AskRequest {
  title: string;
  body?: ReactNode;
  fields: AskField[];
  confirmLabel: string;
  danger?: boolean;
  /** The popup's icon and colour, where the form is of one area of the app (ModalTone) — a pen in the brand's otherwise. */
  icon?: LucideIcon;
  tone?: ModalTone;
}

/** `const [ask, dialog] = useAsk()` — render `dialog`, then
 *  `const v = await ask({...}); if (!v) return;` — v holds each field's text
 *  by name. The browser checks the fields (required, min, max) before it
 *  answers; a date field is a date picker, not typed YYYY-MM-DD. */
export function useAsk(): [(req: AskRequest) => Promise<Record<string, string> | null>, ReactNode] {
  const [pending, setPending] = useState<{ req: AskRequest; resolve: (v: Record<string, string> | null) => void } | null>(null);
  const ask = (req: AskRequest) => new Promise<Record<string, string> | null>((resolve) => setPending({ req, resolve }));
  const answer = (v: Record<string, string> | null) => { pending?.resolve(v); setPending(null); };
  return [ask, pending ? <AskDialog {...pending.req} onAnswer={answer} /> : null];
}

function AskDialog({ title, body, fields, confirmLabel, danger = false, icon = PenLine, tone = "brand", onAnswer }: AskRequest & { onAnswer: (v: Record<string, string> | null) => void }) {
  return (
    <Modal title={title} icon={danger ? TriangleAlert : icon} tone={danger ? "danger" : tone} onClose={() => onAnswer(null)} width="max-w-md">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          onAnswer(Object.fromEntries(fields.map((f) => [f.name, String(fd.get(f.name) ?? "").trim()])));
        }}
      >
        {body && <div className="text-sm mb-3">{body}</div>}
        <div className="space-y-3">
          {fields.map((f) => (
            <label key={f.name} className="block">
              <span className="filter-label block mb-1">{f.label}</span>
              {f.type === "select" ? (
                <select name={f.name} defaultValue={f.defaultValue ?? ""} required={f.required} className="ctl w-full">
                  {(f.options ?? []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              ) : (
                <input
                  name={f.name} type={f.type} defaultValue={f.defaultValue} placeholder={f.placeholder} required={f.required}
                  min={f.min} max={f.max} step={f.step}
                  className={`ctl w-full ${f.type === "number" || f.type === "date" ? "tabnum ltr" : ""}`}
                />
              )}
              {f.hint && <span className="block text-xs text-muted mt-1">{f.hint}</span>}
            </label>
          ))}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => onAnswer(null)}>Cancel</button>
          <button type="submit" className={`btn btn-sm ${danger ? "btn-danger-solid" : "btn-primary"}`}>{confirmLabel}</button>
        </div>
      </form>
    </Modal>
  );
}
