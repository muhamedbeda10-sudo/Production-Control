"use client";

import { useRef, useState, type DragEvent } from "react";
import { Paperclip } from "lucide-react";

// Files brought to a chat without the 📎 — the assistant's and the team's:
// dragged from the desktop or a folder and dropped anywhere on it, or pasted.
// The browser is never left to open a dropped file in the app's place, even
// while nothing can be attached.

const draggingFiles = (e: DragEvent) => e.dataTransfer.types.includes("Files");
// a dialog over the chat is drawn elsewhere on the page, but its events still
// climb the chat's tree — a file let go on it is not meant for the message
const inArea = (e: DragEvent) => e.currentTarget.contains(e.target as Node);

/** What the clipboard holds that is meant as files. Cells copied from Excel
 *  (or a paragraph from Word) carry a picture of themselves beside their
 *  text — the text is what was meant, so nothing is taken then. */
export function pastedFiles<T>(clip: { files: ArrayLike<T>; types: readonly string[] }): T[] {
  if (clip.files.length === 0 || clip.types.includes("text/plain")) return [];
  return Array.from(clip.files);
}

export function useFileDrop({ can, onFiles, onRefused }: {
  /** Whether a drop would be taken now. */
  can: boolean;
  onFiles: (files: File[]) => void;
  /** A drop while nothing can be attached — to say why. */
  onRefused?: () => void;
}) {
  const [over, setOver] = useState(false);
  // counted in and out: the drag enters and leaves every element on its way
  const depth = useRef(0);
  return {
    /** A file is held over the area, and letting go would attach it. */
    dragging: over && can,
    handlers: {
      onDragEnter: (e: DragEvent) => {
        if (!draggingFiles(e)) return;
        depth.current++;
        setOver(inArea(e));
      },
      onDragOver: (e: DragEvent) => {
        if (!draggingFiles(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = can && inArea(e) ? "copy" : "none";
      },
      onDragLeave: (e: DragEvent) => {
        if (!draggingFiles(e)) return;
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setOver(false);
      },
      onDrop: (e: DragEvent) => {
        if (!draggingFiles(e)) return;
        e.preventDefault();
        depth.current = 0;
        setOver(false);
        if (!inArea(e)) return;
        if (can) onFiles([...e.dataTransfer.files]);
        else onRefused?.();
      },
    },
  };
}

/** Where a held file lands, over the conversation. */
export function FileDropHint({ hint }: { hint: string }) {
  return (
    <div className="file-drop" aria-hidden>
      <Paperclip size={22} />
      <span className="font-semibold">Drop to attach</span>
      <span className="text-xs text-muted">{hint}</span>
    </div>
  );
}
