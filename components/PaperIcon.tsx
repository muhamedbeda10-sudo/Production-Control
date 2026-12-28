"use client";

import { uploadExt } from "@/lib/domain/uploadFiles";

// What a kept paper is, by its file's name: a photo, a PDF or a sheet.

export type PaperKind = "image" | "pdf" | "sheet" | "other";
export const paperKindOf = (name: string): PaperKind => {
  const ext = uploadExt(name);
  if ([".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"].includes(ext)) return "image";
  if (ext === ".pdf") return "pdf";
  if ([".xlsx", ".xls", ".csv"].includes(ext)) return "sheet";
  return "other";
};
