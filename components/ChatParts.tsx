"use client";

// The chat's small pieces: a contact's disc, an order's chip and a file on a
// message, with the limits on what a message may carry (components/ChatClient.tsx).

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { FileText, FileSpreadsheet, File as FileGlyph, Package, Users, X } from "lucide-react";
import { orderHref } from "@/lib/domain/links";
import type { ChatAttachment, ChatMessageDTO, ThreadKind } from "@/lib/server/chat";
import { PhotoButton, type Photo } from "@/components/PhotoViewer";
import { compressImage } from "@/lib/imageCompress";
import { CHAT_MAX_FILES, uploadAllowed, uploadProblem } from "@/lib/domain/uploadFiles";

export const sizeLabel = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

export const isImage = (a: ChatAttachment) => a.type.startsWith("image/");

export function docIcon(name: string) {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (["xls", "xlsx", "csv"].includes(ext)) return <FileSpreadsheet size={18} className="shrink-0 text-brand-ink" />;
  if (["pdf", "doc", "docx"].includes(ext)) return <FileText size={18} className="shrink-0 text-brand-ink" />;
  return <FileGlyph size={18} className="shrink-0" />;
}

/** Contact-list preview when a message has no text. */
export const previewLabel = (m: ChatMessageDTO) =>
  m.body ||
  (m.attachments.length > 0 ? (isImage(m.attachments[0]) ? "📷 Photo" : `📎 ${m.attachments[0].name}`) : m.mo ? `📦 ${m.mo}` : "");

/** A file waiting in the composer — a photo with a thumbnail of itself. */
export type PendingFile = { file: File; preview: string | null };

const release = (gone: readonly PendingFile[]) => {
  for (const p of gone) if (p.preview) URL.revokeObjectURL(p.preview);
};

/** The files waiting to go with the next message, however they came — the
 *  📎, a drop on the conversation, a paste. Photos shrink in the browser
 *  BEFORE they queue: a 10 MB phone shot becomes a light JPEG, which also
 *  keeps the no-Blob fallback possible. */
export function usePendingFiles() {
  const [pending, setPending] = useState<PendingFile[]>([]);
  // what the handlers read: a paste right after a drop sees the room truly left
  const latest = useRef<PendingFile[]>([]);
  // left with files still waiting: their thumbnails go with it
  useEffect(() => () => release(latest.current), []);

  const set = useCallback((next: PendingFile[]) => {
    latest.current = next;
    setPending(next);
  }, []);
  /** Queue what may go; the first reason something could not, or null. */
  const add = useCallback(async (incoming: readonly File[]): Promise<string | null> => {
    let problem: string | null = null;
    // by its own name, before a photo is re-encoded under another
    const taken = incoming.filter((f) => {
      if (uploadAllowed(f.name)) return true;
      problem ??= uploadProblem(f);
      return false;
    });
    const prepared = await Promise.all(taken.map((f) => compressImage(f)));
    const next = [...latest.current];
    for (const f of prepared) {
      const why = uploadProblem(f, { have: next.length, max: CHAT_MAX_FILES });
      if (why) {
        problem ??= why;
        continue;
      }
      next.push({ file: f, preview: f.type.startsWith("image/") ? URL.createObjectURL(f) : null });
    }
    set(next);
    return problem;
  }, [set]);

  /** Take these out — removed by hand, or sent. */
  const remove = useCallback((gone: readonly PendingFile[]) => {
    release(gone);
    set(latest.current.filter((p) => !gone.includes(p)));
  }, [set]);

  return { pending, add, remove };
}

export function PendingFileChip({ p, onRemove }: { p: PendingFile; onRemove: () => void }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-lg bg-surface border px-2 py-1 text-xs font-semibold max-w-[220px]">
      {p.preview ? (
        // eslint-disable-next-line @next/next/no-img-element -- a file still in the browser
        <img src={p.preview} alt="" className="w-8 h-8 rounded object-cover shrink-0" />
      ) : (
        docIcon(p.file.name)
      )}
      <span className="truncate">{p.file.name}</span>
      <span className="text-muted text-[11px] shrink-0">{sizeLabel(p.file.size)}</span>
      <button type="button" onClick={onRemove} aria-label={`Remove ${p.file.name}`} title="Remove" className="-me-1 grid place-items-center w-6 h-6 rounded hover:bg-surface-3 shrink-0">
        <X size={13} />
      </button>
    </span>
  );
}

// six hues cycled by account id — the theme's own (--avatar-1..6 in
// app/globals.css, lifted on the dark sheet so a sender's name stays
// readable): `.avatar-h1`…`.avatar-h6` set --avatar, which the disc, the
// sender's name and a quote's edge read
export const avatarClass = (id: number) => `avatar-h${(id % 6) + 1}`;

export function Avatar({ contact, size = 9 }: { contact: { kind: ThreadKind; id: number; name: string }; size?: 8 | 9 | 10 }) {
  const px = { 8: "w-8 h-8 text-xs", 9: "w-9 h-9 text-sm", 10: "w-10 h-10 text-sm" }[size];
  return (
    <span
      className={`${px} ${avatarClass(contact.id + (contact.kind === "group" ? 3 : 0))} avatar-disc shrink-0 rounded-full font-extrabold grid place-items-center shadow-sm`}
    >
      {contact.kind === "group" ? <Users size={size * 2 - 2} /> : contact.name.trim().charAt(0).toUpperCase()}
    </span>
  );
}

/** The order chip inside a bubble — opens the MO on the Plan Tracker. */
export function MoChip({ mo, mine }: { mo: string; mine: boolean }) {
  return (
    <Link
      href={orderHref({ mo })}
      className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 mb-1 text-xs font-bold border transition-colors ${
        mine ? "bg-white/40 border-black/10 hover:bg-white/60 dark:bg-black/20 dark:border-white/10 dark:hover:bg-black/30"
             : "bg-brand-light text-brand-ink border-transparent hover:opacity-80"
      }`}
      title={`Open ${mo} on the Plan Tracker`}
    >
      <Package size={13} className="shrink-0" />
      <span className="truncate max-w-[180px]">{mo}</span>
    </Link>
  );
}

/** One file on a message; a photo opens in the photo viewer, stepping
 *  through the message's other photos. */
export function AttachmentView({ a, photos }: { a: ChatAttachment; photos: Photo[] }) {
  if (isImage(a)) {
    return (
      <PhotoButton photos={photos} index={Math.max(0, photos.findIndex((p) => p.src === a.url))}>
        {/* eslint-disable-next-line @next/next/no-img-element -- runtime uploads, size unknown at build */}
        <img src={a.url} alt={a.name} className="rounded-lg max-h-56 max-w-full object-cover shadow-sm" loading="lazy" />
      </PhotoButton>
    );
  }
  return (
    <a
      href={a.url}
      target="_blank"
      rel="noreferrer"
      download={a.name}
      className="flex items-center gap-2.5 rounded-lg border border-black/10 dark:border-white/10 bg-white/50 dark:bg-black/20 px-2.5 py-2 hover:bg-white/80 dark:hover:bg-black/30 transition-colors"
      title={`Download ${a.name}`}
    >
      {docIcon(a.name)}
      <span className="min-w-0">
        <span className="block truncate text-xs font-bold max-w-[200px]">{a.name}</span>
        <span className="block text-[11px] opacity-60">{sizeLabel(a.size)}</span>
      </span>
    </a>
  );
}
