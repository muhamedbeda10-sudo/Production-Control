"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Modal } from "@/components/Modal";
import { buttonClass } from "@/components/primitives";

// The app's own dialogs in place of the browser's confirm() and prompt():
// each names what changes, and the safe answer holds the focus.

// ---- confirmation that names what changes ----

export interface ConfirmRequest {
  title: string;
  /** What is about to happen, in a sentence. */
  body?: ReactNode;
  /** Exactly which records change — one line each. */
  items?: string[];
  /** The button that does it, named by its result ("Delete the stop"), never "OK". */
  confirmLabel: string;
  /** The safe button, by its result too ("Keep it"). */
  keepLabel?: string;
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

export function ConfirmDialog({ title, body, items, confirmLabel, keepLabel = "Go back", danger = false, onAnswer }: ConfirmRequest & { onAnswer: (ok: boolean) => void }) {
  const cancel = useRef<HTMLButtonElement>(null);
  // the safe answer holds the focus: Enter on a destructive dialog cancels
  useEffect(() => { cancel.current?.focus(); }, []);
  const shown = items?.slice(0, LIST_MAX) ?? [];
  const more = (items?.length ?? 0) - shown.length;
  return (
    <Modal title={title} onClose={() => onAnswer(false)} width="max-w-[440px]">
      {body && <div className="text-sm">{body}</div>}
      {shown.length > 0 && (
        <ul className="mt-2 max-h-56 overflow-y-auto bg-surface-2 px-3 py-2 text-sm ltr tabnum space-y-0.5">
          {shown.map((s, i) => <li key={i} className="break-words">{s}</li>)}
          {more > 0 && <li className="text-muted">and {more} more</li>}
        </ul>
      )}
      <div className="modal-actions">
        <button ref={cancel} type="button" className="hd-btn btn-lg hd-btn-plain" onClick={() => onAnswer(false)}>{keepLabel}</button>
        <button type="button" className={buttonClass(danger ? "danger-solid" : "primary")} onClick={() => onAnswer(true)}>{confirmLabel}</button>
      </div>
    </Modal>
  );
}
