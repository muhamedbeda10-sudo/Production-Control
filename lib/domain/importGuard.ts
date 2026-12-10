import { formatDateTime } from "./format";

// The guard against a file counted twice — a paper read on the Plan Tracker
// and a plan workbook, both lines alike: every file saved from is kept by the
// SHA-256 of its bytes (ImportFile), and picked again the screen says who
// saved from it and when, before anything is saved. (The Daily log's top-up
// of a day's pieces left with the Daily log, D210.)

export type ImportKind = "daily-sheet" | "photo" | "plan" | "report";

/** A SHA-256 as the app keeps it: 64 lower-case hex digits. */
export const isSha256 = (x: unknown): x is string => typeof x === "string" && /^[0-9a-f]{64}$/.test(x);

/** A file as a save names it: its bytes' SHA-256 as the read gave it, its
 *  name and size, and the row this popup's earlier save already made of it. */
export interface ImportFileRef {
  sha256: string;
  name: string;
  size: number;
  importId: number | null;
}

/** A save's file, held to its shape — null when it names no real hash. */
export function importFileRef(x: unknown): ImportFileRef | null {
  const o = x && typeof x === "object" ? (x as Record<string, unknown>) : null;
  if (!o || !isSha256(o.sha256)) return null;
  const size = Number(o.size);
  const id = Number(o.importId);
  return {
    sha256: o.sha256,
    name: String(o.name ?? "").slice(0, 200),
    size: Number.isInteger(size) && size >= 0 ? size : 0,
    importId: Number.isInteger(id) && id > 0 ? id : null,
  };
}

/** An earlier save from the same file, as the screens say it. */
export interface PriorImport {
  id: number;
  atISO: string;
  by: string | null;
  /** What it was saved as: the report's day, the plan and its month. */
  about: string | null;
  lines: number;
  again: boolean;
}

/** "24 Nov 14:05 by Ali — the report of 2026-11-23 · 42 lines". */
export function priorWords(p: PriorImport, now: Date = new Date()): string {
  return `${formatDateTime(p.atISO, now)} by ${p.by?.trim() || "someone"}${p.about ? ` — ${p.about}` : ""}${p.lines > 0 ? ` · ${p.lines} line${p.lines === 1 ? "" : "s"}` : ""}`;
}
