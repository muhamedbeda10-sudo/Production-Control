"use client";

import { useCallback, useState } from "react";
import { Check, Trash2, X } from "lucide-react";
import { useConfirm } from "@/components/DataTable";
import { useAction } from "@/components/CloseoutAction";
import { formatDateTime } from "@/lib/domain/format";
import type { CloseoutEntryView, CloseoutNoteView } from "@/lib/domain/closeout";
import { addCloseoutNote, deleteCloseoutNote, updateCloseoutNote } from "@/app/handover/actions";
import { Badge } from "@/components/Badge";

// ---- Notes: a list per row, newest first — click one to rewrite it, click
// the line under them to add one; each deletable ----

// a moment on the factory clock, in the app's one date format
const stamp = (iso: string): string => formatDateTime(iso);

/** The one field a note is typed in — a new one or a rewrite. Enter or Save
 *  keeps it, Escape or Cancel drops it. Leaving the field keeps the draft
 *  open, unsaved: a note is saved only when asked (audit UI-11). */
function NoteField({ value, onChange, onSubmit, onCancel, disabled, placeholder, title }: {
  value: string; onChange: (v: string) => void; onSubmit: () => void; onCancel: () => void; disabled: boolean; placeholder: string; title: string;
}) {
  return (
    <div className="flex items-center gap-1 no-print">
      <input type="text"
        autoFocus
        value={value}
        disabled={disabled}
        onChange={(ev) => onChange(ev.target.value)}
        onKeyDown={(ev) => {
          if (ev.key === "Enter" && !ev.nativeEvent.isComposing) { ev.preventDefault(); onSubmit(); }
          else if (ev.key === "Escape") { ev.preventDefault(); onCancel(); }
        }}
        placeholder={placeholder}
        title={title}
        aria-label={title}
        dir="auto"
        className="px-2 py-1 text-xs w-full min-w-0"
      />
      <button type="button" className="icon-btn shrink-0 text-ok-fg" onClick={onSubmit} disabled={disabled} title="Save the note (Enter)" aria-label="Save the note">
        <Check size={14} aria-hidden />
      </button>
      <button type="button" className="icon-btn shrink-0" onClick={onCancel} disabled={disabled} title="Cancel (Escape)" aria-label="Cancel the note">
        <X size={14} aria-hidden />
      </button>
    </div>
  );
}

/** What became of the last save of a note: "Saving…", a short "Saved" that
 *  fades, or the error, which stays — read out either way (UI-10, UI-11). */
function NoteStatus({ pending, msg }: { pending: boolean; msg: { ok: boolean; text: string } | null }) {
  if (pending) return <span role="status" className="text-label text-muted no-print">Saving…</span>;
  if (!msg) return null;
  return msg.ok
    ? <span role="status" className="note-saved inline-flex items-center gap-0.5 text-label font-semibold text-ok-fg no-print"><Check size={11} aria-hidden />{msg.text}</span>
    : <span role="alert" className="text-label text-bad-fg">{msg.text}</span>;
}

/** Rewriting one note in place: the pencil opens the field with the text as
 *  it is; an unchanged or emptied text is dropped, not saved. The note opened
 *  is held on to — a note that lands on the row meanwhile does not take the
 *  draft. */
function useNoteEdit(n: CloseoutNoteView | undefined) {
  const edit = useAction();
  const [target, setTarget] = useState<CloseoutNoteView | null>(null);
  const [draft, setDraft] = useState("");
  const start = useCallback(() => { if (!n) return; setDraft(n.text); setTarget(n); }, [n]);
  const cancel = useCallback(() => { setTarget(null); setDraft(""); }, []);
  const submit = useCallback(() => {
    if (!target) return;
    const body = draft.trim();
    if (!body || body === target.text) { cancel(); return; }
    const fd = new FormData();
    fd.set("noteId", String(target.id));
    fd.set("text", body);
    edit.run(updateCloseoutNote, fd, "Saved.", cancel);
  }, [target, draft, edit, cancel]);
  const editing = target !== null;
  const field = editing ? (
    <NoteField value={draft} onChange={setDraft} onSubmit={submit} onCancel={cancel} disabled={edit.pending} placeholder="Rewrite the note, Enter to save" title="Rewrite the note and press Enter — it keeps its time and author" />
  ) : null;
  // the last save's outcome, not while a new rewrite is being typed (an error stays)
  const status = edit.pending || !editing || edit.msg?.ok === false ? <NoteStatus pending={edit.pending} msg={edit.msg} /> : null;
  return { editing, start, cancel, field, status, pending: edit.pending };
}

const EDIT_NOTE_TITLE = "Click to rewrite this note — it keeps its time and author";
const ADD_NOTE_TITLE = "Click to add a note — kept with the time and your name";

/** A note's text as the thing to click to rewrite it — plain text for a
 *  reader who cannot edit. */
function NoteText({ children, title, canEdit, onClick, className = "" }: {
  children: React.ReactNode; title: string; canEdit: boolean; onClick: () => void; className?: string;
}) {
  if (!canEdit) return <div className={className} title={title}>{children}</div>;
  return (
    <button type="button" className="block min-h-6 w-full text-start cursor-text rounded hover:bg-surface-2" title={`${title}\n${EDIT_NOTE_TITLE}`} onClick={onClick}>
      <span className={`block ${className}`}>{children}</span>
    </button>
  );
}

/** The line under a row's notes that adds one — click it and type. */
function AddNoteLine({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="block min-h-6 w-full text-start cursor-text text-muted italic hover:text-foreground no-print" title={ADD_NOTE_TITLE} onClick={onClick}>
      Add a note…
    </button>
  );
}

/** A note's material pill: the code the ERP's message names short. */
function NotePills({ n }: { n: CloseoutNoteView }) {
  return n.blockedItem ? <Badge tone="danger" className="ltr me-1" title="Noted short on the ERP">{n.blockedItem}</Badge> : null;
}

function Note({ n, canEdit }: { n: CloseoutNoteView; canEdit: boolean }) {
  const del = useAction();
  const edit = useNoteEdit(n);
  const [confirmDelete, confirmDialog] = useConfirm();
  return (
    <li className="group flex items-start gap-1">
      <div className="min-w-0 flex-1">
        {edit.editing ? edit.field : (
          <NoteText title={n.text} canEdit={canEdit} onClick={edit.start}>
            <NotePills n={n} />
            <span className="whitespace-pre-wrap break-words" dir="auto">{n.text}</span>
          </NoteText>
        )}
        <div className="text-label text-muted">
          <span className="tabnum ltr" suppressHydrationWarning>{stamp(n.atISO)}</span>
          {n.by && <span> · {n.by}</span>}
        </div>
        {edit.status}
        {del.msg?.ok === false && <span role="alert" className="text-label text-bad-fg">{del.msg.text}</span>}
      </div>
      {canEdit && !edit.editing && (
        <button
          type="button"
          className="hd-btn hd-btn-quiet btn-red shrink-0 opacity-40 group-hover:opacity-100 no-print"
          title="Delete this note"
          aria-label="Delete this note"
          disabled={del.pending}
          onClick={async () => {
            const ok = await confirmDelete({
              title: "Delete this note?",
              items: [`${n.text}${n.by ? ` — ${n.by}` : ""}, ${stamp(n.atISO)}`],
              confirmLabel: "Delete note",
              danger: true,
            });
            if (!ok) return;
            const fd = new FormData();
            fd.set("noteId", String(n.id));
            del.run(deleteCloseoutNote, fd, "Deleted.");
          }}
        >
          <Trash2 size={13} aria-hidden />
        </button>
      )}
      {confirmDialog}
    </li>
  );
}

/**
 * A row's notes in two lines at most: the newest, cut with an ellipsis (the
 * whole text in its tooltip), and "+N earlier" to open the full list. A click
 * on the newest note rewrites it; a new note is typed on the "Add a note…"
 * line under it; Enter keeps it, Escape drops it.
 */
export function NotesCell({ e, canEdit }: { e: CloseoutEntryView; canEdit: boolean }) {
  const add = useAction();
  const [draft, setDraft] = useState("");
  const [adding, setAdding] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const latest = e.notes[0];
  // the newest note is rewritten right here, without opening the list
  const edit = useNoteEdit(latest);
  function submit() {
    const body = draft.trim();
    if (!body) { setAdding(false); return; }
    const fd = new FormData();
    fd.set("id", String(e.id));
    fd.set("text", body);
    add.run(addCloseoutNote, fd, "Saved.", () => { setDraft(""); setAdding(false); });
  }
  function cancelAdd() { setDraft(""); setAdding(false); }
  const earlier = e.notes.length - 1;
  return (
    <div className="flex flex-col gap-1 min-w-0">
      {expanded ? (
        <ul className="space-y-1.5">
          {e.notes.map((n) => <Note key={n.id} n={n} canEdit={canEdit} />)}
        </ul>
      ) : edit.editing ? (
        edit.field
      ) : latest ? (
        <NoteText className="line-clamp-2 break-words" title={`${latest.text}\n— ${stamp(latest.atISO)}${latest.by ? ` · ${latest.by}` : ""}`} canEdit={canEdit} onClick={edit.start}>
          <NotePills n={latest} />
          <span dir="auto">{latest.text}</span>
          <span className="text-label text-muted"> · <span className="tabnum ltr" suppressHydrationWarning>{stamp(latest.atISO)}</span>{latest.by && ` · ${latest.by}`}</span>
        </NoteText>
      ) : (
        !canEdit && <span className="text-muted">—</span>
      )}
      {!expanded && edit.status}
      {e.notes.length > 0 && (earlier > 0 || expanded) && (
        <button type="button" className="self-start text-label font-semibold text-brand-ink hover:underline no-print" onClick={() => { edit.cancel(); setExpanded((v) => !v); }} aria-expanded={expanded}>
          {expanded ? "Show the newest only" : `+${earlier} earlier`}
        </button>
      )}
      {canEdit && (adding ? (
        <NoteField value={draft} onChange={setDraft} onSubmit={submit} onCancel={cancelAdd} disabled={add.pending} placeholder="Type the note, Enter to save" title="Type a note and press Enter — it is kept with the time and your name" />
      ) : (
        <AddNoteLine onClick={() => setAdding(true)} />
      ))}
      {(!adding || add.pending || add.msg?.ok === false) && <NoteStatus pending={add.pending} msg={add.msg} />}
    </div>
  );
}
