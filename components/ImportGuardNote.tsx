"use client";

import type { ReactNode } from "react";
import { CopyCheck, TriangleAlert } from "lucide-react";
import { priorWords, type PriorImport } from "@/lib/domain/importGuard";

// What the daily report's and the photo's popups say before Save when the
// file was saved from before, or when the Daily log already holds pieces for
// some of its lines (lib/domain/importGuard.ts): who saved it and when, how
// many lines add nothing or only what is missing — and the one choice that
// counts pieces twice on purpose, "Add on top" (on a file already saved
// from, an admin's alone).

export function ImportGuardNote({ files, what, held, full, onTop, setOnTop, isAdmin, busy, children }: {
  /** The files saved from before, each with its saves (the newest first). */
  files: { label?: string; prior: PriorImport[] }[];
  /** "report" | "photo". */
  what: string;
  /** The lines whose day already holds pieces — and, of them, those that add nothing. */
  held: number;
  full: number;
  onTop: boolean;
  setOnTop: (v: boolean) => void;
  isAdmin: boolean;
  busy?: boolean;
  children?: ReactNode;
}) {
  const again = files.filter((f) => f.prior.length > 0);
  if (again.length === 0 && held === 0) return null;
  const locked = again.length > 0 && !isAdmin;
  return (
    <div className="rounded-lg border border-warn-fg bg-warn-bg px-3 py-2 text-sm text-warn-fg" role="status">
      {again.map((f, i) => (
        <p key={i} className="flex items-start gap-1.5 font-semibold">
          <TriangleAlert size={15} className="mt-0.5 shrink-0" aria-hidden />
          <span>
            {f.label ? `${f.label}: this` : "This"} {what} was already saved from — {priorWords(f.prior[0])}
            {f.prior.length > 1 ? ` (and ${f.prior.length - 1} time${f.prior.length === 2 ? "" : "s"} before)` : ""}.
          </span>
        </p>
      ))}
      {held > 0 ? (
        <p className="flex items-start gap-1.5">
          <CopyCheck size={15} className="mt-0.5 shrink-0" aria-hidden />
          <span>
            {held} line{held === 1 ? "" : "s"} already {held === 1 ? "has" : "have"} pieces on the Daily log for {held === 1 ? "its" : "their"} day.{" "}
            {onTop
              ? "They go on top — those pieces count twice."
              : `Nothing is counted twice: ${full === held ? (held === 1 ? "it adds nothing" : "they add nothing") : full > 0 ? `${full} add nothing, the other${held - full === 1 ? "" : "s"} only what is missing` : "only what is missing is added"}.`}
          </span>
        </p>
      ) : (
        <p>Lines the day already holds are not added again — only what is missing goes in.</p>
      )}
      {children}
      {(held > 0 || onTop) && (
        <label className={`mt-1 flex items-center gap-1.5 font-semibold ${locked ? "opacity-60" : "cursor-pointer"}`} title={locked ? "Only an admin adds a file already saved from on top again" : undefined}>
          <input type="checkbox" checked={onTop} disabled={busy || locked} onChange={(e) => setOnTop(e.target.checked)} />
          Add on top instead — count these pieces again{locked ? " (admins only: this file was already saved from)" : again.length > 0 ? " (admin)" : ""}
        </label>
      )}
    </div>
  );
}
