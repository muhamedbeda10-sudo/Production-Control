"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { MessageSquareText } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { PaperDock, PaperIcon, PaperViewer, usePaperDockRoom } from "@/components/PaperViewer";
import { formatDateTime } from "@/lib/domain/format";
import type { RecordedFile } from "@/lib/server/tracking";
import { turnPaper } from "@/app/log/actions";

// The papers a page's rows were recorded from, opened in the one viewer (#895, #902, #914): on a wide screen docked
// beside the page's content (the rows stay usable, another paper swaps it), on a phone over the page. The rows of the
// open paper are marked (`PaperRow`, or the `paper-shown` class) and the first of them is scrolled into its table's
// view. The Log's production and extra work rows and Shifts' attendance use it.

/** One recording's papers: its kept files, the words its rows were read from, who recorded it and when. */
export interface PaperSet { files: readonly RecordedFile[]; text?: string | null; by?: string | null; at?: string | null; rows?: number }

/** A row's place on its paper's photo (#931): the file and the band the row was written on (0 top, 1 foot). */
export type PaperPlace = { file: number; top: number; bottom: number };

const PaperCtx = createContext<{ shown: number | null; open: (recording: number, start: number, focus?: PaperPlace | null) => void; close: () => void; papers: Record<number, PaperSet> }>({
  shown: null, open: () => {}, close: () => {}, papers: {},
});

/** The open paper (a recording's id) and how to open one: a file of it by its index, past them its words. */
export const usePaperPanel = () => useContext(PaperCtx);

const subOf = (p: PaperSet) => [p.by ?? "—", p.at ? formatDateTime(p.at) : null, p.rows !== undefined ? `${p.rows} row${p.rows === 1 ? "" : "s"}` : null].filter(Boolean).join(" · ");

export function PaperPanel({ papers, className, children, actions, keepTurn = true }: { papers: Record<number, PaperSet>; /** the content's own layout (e.g. its spacing) */ className?: string; children: ReactNode;
  /** The page's own buttons for the paper shown (the Log's review mark, #931). */
  actions?: (recording: number) => ReactNode;
  /** A photo's turn is kept on its recording (#930); false where the papers are no recording's (a request's email, #998). */
  keepTurn?: boolean }) {
  // the paper open is in the address (?paper=, Beda 16-12): Back from a Trace link opens it again, its rows picked
  const asked = Number(useSearchParams().get("paper"));
  const [viewing, setViewingNow] = useState<{ recording: number; start: number; focus?: PaperPlace | null } | null>(() => (Number.isInteger(asked) && asked > 0 ? { recording: asked, start: 0 } : null));
  const setViewing = (v: typeof viewing) => {
    setViewingNow(v);
    const u = new URL(window.location.href);
    if (v) u.searchParams.set("paper", String(v.recording)); else u.searchParams.delete("paper");
    window.history.replaceState(window.history.state, "", u);
  };
  // a photo turned upright here, until the page reads it back (#930): "recording:index" -> its turn
  const [turns, setTurns] = useState<Record<string, number>>({});
  const docked = usePaperDockRoom();
  const main = useRef<HTMLDivElement>(null);
  const shown = viewing?.recording ?? null;
  // the open paper's rows come into their table's view by themselves when they are not in it (#902)
  useEffect(() => {
    if (shown === null) return;
    const row = main.current?.querySelector<HTMLElement>("tr.paper-shown");
    const frame = row?.closest<HTMLElement>(".dt");
    if (!row || !frame) return;
    const r = row.getBoundingClientRect(), f = frame.getBoundingClientRect(), head = row.closest("table")?.tHead?.getBoundingClientRect().height ?? 0;
    if (r.top < f.top + head || r.bottom > f.bottom) row.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [shown]);
  const p = viewing ? papers[viewing.recording] : undefined;
  const view = viewing && p ? {
    files: p.files.map((f, i) => ({ ...f, turn: turns[`${viewing.recording}:${i}`] ?? f.turn })), text: p.text, start: viewing.start, sub: subOf(p),
    onClose: () => setViewing(null), focus: viewing.focus, actions: actions?.(viewing.recording),
    // kept on the paper so it opens upright next time, on every screen; a refusal (no right, the paper moved) keeps the turn here only
    onTurn: (index: number, turn: number) => {
      const rec = viewing.recording, f = p.files[index];
      setTurns((t) => ({ ...t, [`${rec}:${index}`]: turn }));
      if (f && keepTurn) void turnPaper({ recording: rec, index, name: f.name, turn: turn as 0 | 90 | 180 | 270 }).catch(() => undefined);
    },
  } : null;
  const split = !!view && docked === true;
  return (
    <PaperCtx.Provider value={{ shown: view ? shown : null, open: (recording, start, focus) => setViewing({ recording, start: focus ? focus.file : start, focus }), close: () => setViewing(null), papers }}>
      <div className={split ? "paper-split" : undefined}>
        <div ref={main} className={[split && "paper-split-main", className].filter(Boolean).join(" ") || undefined}>{children}</div>
        {split && <PaperDock key={viewing!.recording} {...view} />}
      </div>
      {view && docked === false && <PaperViewer {...view} />}
    </PaperCtx.Provider>
  );
}

/** A kept paper opens in the app's own viewer (Beda 14-12: never another tab); one not kept shows its name only. */
export function FileLink({ f, onOpen }: { f: RecordedFile; onOpen: () => void }) {
  return f.url
    ? <button type="button" className="log-file" onClick={onOpen} title={`Show ${f.name}`}><PaperIcon name={f.name} /><span>{f.name}</span></button>
    : <span className="log-file log-file-off" title="Not kept"><PaperIcon name={f.name} /><span>{f.name}</span></span>;
}

/** A recording's papers as links into the viewer: each kept file, then its words (named `words`) when it has them. */
export function PaperLinks({ recording, words = "Words" }: { recording: number; words?: string }) {
  const { papers, open } = usePaperPanel();
  const p = papers[recording];
  if (!p) return null;
  return (
    <span className="inline-flex flex-wrap gap-x-2 gap-y-0.5">
      {p.files.map((f, i) => <FileLink key={f.name} f={f} onOpen={() => open(recording, i)} />)}
      {p.text?.trim() && <button type="button" className="log-file" onClick={() => open(recording, p.files.length)} title={p.text}><MessageSquareText size={14} aria-hidden /><span>{words}</span></button>}
    </span>
  );
}

/** A table row marked while a paper it was recorded from is open. */
export function PaperRow({ recordings, className, children }: { recordings: readonly number[]; className?: string; children: ReactNode }) {
  const { shown } = usePaperPanel();
  const on = shown !== null && recordings.includes(shown);
  return <tr className={[className, on && "paper-shown"].filter(Boolean).join(" ") || undefined}>{children}</tr>;
}
