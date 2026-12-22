"use client";

import { useSyncExternalStore } from "react";
import { FileImage, FileSpreadsheet, FileText } from "lucide-react";
import { uploadExt } from "@/lib/domain/uploadFiles";

// What a page needs of a paper before one is opened: its kind's icon and whether there is room beside the page. The viewer
// itself (components/PaperViewer.tsx) loads with the first paper opened.

export type PaperKind = "image" | "pdf" | "sheet" | "other";
export const paperKindOf = (name: string): PaperKind => {
  const ext = uploadExt(name);
  if ([".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"].includes(ext)) return "image";
  if (ext === ".pdf") return "pdf";
  if ([".xlsx", ".xls", ".csv"].includes(ext)) return "sheet";
  return "other";
};

/** A paper's icon by its kind. */
export function PaperIcon({ name, size = 14 }: { name: string; size?: number }) {
  const k = paperKindOf(name);
  return k === "sheet" ? <FileSpreadsheet size={size} aria-hidden /> : k === "pdf" || k === "other" ? <FileText size={size} aria-hidden /> : <FileImage size={size} aria-hidden />;
}

/** Room for the paper beside the page (the design system's large screens); a phone opens it over the page. Null on
 *  the server, where it is not known: nothing is drawn there (a paper open from the address, `?paper=`, would portal). */
const DOCK_QUERY = "(min-width: 1024px)";
export function usePaperDockRoom(): boolean | null {
  return useSyncExternalStore<boolean | null>(
    (on) => { const m = window.matchMedia(DOCK_QUERY); m.addEventListener("change", on); return () => m.removeEventListener("change", on); },
    () => window.matchMedia(DOCK_QUERY).matches,
    () => null,
  );
}
