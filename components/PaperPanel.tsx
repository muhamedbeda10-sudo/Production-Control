"use client";

import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { MessageSquareText } from "lucide-react";
import { useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import { PaperIcon, usePaperDockRoom } from "@/components/PaperIcon";
import type { PaperPage } from "@/components/PaperViewer";
import { formatDateTime } from "@/lib/domain/format";
import type { RecordedFile } from "@/lib/server/tracking";
import { turnPaper } from "@/app/records/actions";

// the viewer loads with the first paper opened
const PaperDock = dynamic(() => import("@/components/PaperViewer").then((m) => m.PaperDock), { ssr: false });
const PaperViewer = dynamic(() => import("@/components/PaperViewer").then((m) => m.PaperViewer), { ssr: false });

// The papers a page's rows were recorded from, opened in the one viewer (#895, #902, #914): on a wide screen docked
// beside the page's content (the rows stay usable, another paper swaps it), on a phone over the page. The rows of the
// open paper are marked (`PaperRow`, or the `paper-shown` class) and the first of them is scrolled into its table's
// view. The Log's production and extra work rows and Shifts' attendance use it.

/** One recording's papers: its kept files, the words its rows were read from, who recorded it and when. */
export interface PaperSet { files: readonly RecordedFile[]; text?: string | null; by?: string | null; at?: string | null; /** how many rows it holds, by kind */ holds?: string;
  /** The page's own pages before the files (a form's Content and Details), and the panel's title. */
  pages?: readonly PaperPage[]; title?: string }

/** A row's place on its paper's photo (#931): the file and the band the row was written on (0 top, 1 foot). */
export type PaperPlace = { file: number; top: number; bottom: number };

const PaperCtx = createContext<{ shown: number | null; open: (recording: number, start: number, focus?: PaperPlace | null) => void; close: () => void; papers: Record<number, PaperSet> }>({
  shown: null, open: () => {}, close: () => {}, papers: {},
});

/** The open paper (a recording's id) and how to open one: a file of it by its index, past them its words. */
export const usePaperPanel = () => useContext(PaperCtx);

// The paper open, for blocks outside the panel (the Log's tab row counts that paper's rows). The address's ?paper= is
// written with history.replaceState, which useSearchParams does not follow (Beda 16-12: the tabs kept the day's counts).
let shownNow: number | null = null;
const shownListeners = new Set<() => void>();
const setShownNow = (v: number | null) => { if (v === shownNow) return; shownNow = v; for (const l of shownListeners) l(); };
const subscribeShown = (l: () => void) => { shownListeners.add(l); return () => { shownListeners.delete(l); }; };
/** The recording open in the page's paper panel (null on the server and when none is open). */
export const useShownPaper = () => useSyncExternalStore(subscribeShown, () => shownNow, () => null);
// The paper the next page opens with, when a tab of the Log is left with one open: the tabs' addresses carry no paper,
// so each tab's page is fetched once for the day and kept (Beda 16-12: switching tabs reloaded for long).
let carried: number | null = null;
/** The open paper goes along to the page the tab opens. */
export const carryPaper = (recording: number | null) => { carried = recording; };

const subOf = (p: PaperSet) => [p.by ?? "—", p.at ? formatDateTime(p.at) : null, p.holds || null].filter(Boolean).join(" · ");

export function PaperPanel({ papers, className, children, actions, above, leave = (go) => go(), keepTurn = true }: { papers: Record<number, PaperSet>; /** the content's own layout (e.g. its spacing) */ className?: string; children: ReactNode;
  /** The page's own buttons for the paper shown (the Log's review mark, #931). */
  actions?: (recording: number) => ReactNode;
  /** What is done on the paper shown, over its photo (a row's fix, #1270). */
  above?: ReactNode;
  /** Asked before the paper closes or another one takes its place, so nothing typed over it is lost. */
  leave?: (go: () => void) => void;
  /** A photo's turn is kept on its recording (#930); false where the papers are no recording's (a printed form). */
  keepTurn?: boolean }) {
  // the paper open is in the address (?paper=, Beda 16-12): Back from a Trace link opens it again, its rows picked
  const asked = Number(useSearchParams().get("paper"));
  const [viewing, setViewing] = useState<{ recording: number; start: number; focus?: PaperPlace | null } | null>(() => {
    const id = Number.isInteger(asked) && asked > 0 ? asked : carried;
    carried = null;
    return id !== null && id > 0 ? { recording: id, start: 0 } : null;
  });
  // a photo turned upright here, until the page reads it back (#930): "recording:index" -> its turn
  const [turns, setTurns] = useState<Record<string, number>>({});
  const docked = usePaperDockRoom();
  const main = useRef<HTMLDivElement>(null);
  const shown = viewing?.recording ?? null;
  useEffect(() => {
    setShownNow(shown);
    const u = new URL(window.location.href);
    if (String(shown ?? "") === (u.searchParams.get("paper") ?? "")) return;
    if (shown !== null) u.searchParams.set("paper", String(shown)); else u.searchParams.delete("paper");
    window.history.replaceState(window.history.state, "", u);
  }, [shown]);
  useEffect(() => () => setShownNow(null), []);
  // the open paper's rows come into their table's view by themselves when they are not in it (#902)
  // checked again once the table has its height (TableFill sizes it after the first paint, Beda 16-12: a paper opened
  // from the address stayed out of view below the extra rows)
  useEffect(() => {
    if (shown === null) return;
    const bring = () => {
      const row = main.current?.querySelector<HTMLElement>("tr.paper-shown");
      const frame = row?.closest<HTMLElement>(".dt");
      if (!row || !frame) return;
      const r = row.getBoundingClientRect(), f = frame.getBoundingClientRect(), head = row.closest("table")?.tHead?.getBoundingClientRect().height ?? 0;
      if (r.top < f.top + head || r.bottom > f.bottom) row.scrollIntoView({ block: "center", behavior: "smooth" });
    };
    bring();
    const later = window.setTimeout(bring, 400);
    return () => window.clearTimeout(later);
  }, [shown]);
  const p = viewing ? papers[viewing.recording] : undefined;
  const view = viewing && p ? {
    files: p.files.map((f, i) => ({ ...f, turn: turns[`${viewing.recording}:${i}`] ?? f.turn })), text: p.text, start: viewing.start, sub: subOf(p), pages: p.pages, title: p.title,
    onClose: () => leave(() => setViewing(null)), focus: viewing.focus, actions: actions?.(viewing.recording), above,
    // kept on the paper so it opens upright next time, on every screen; a refusal (no right, the paper moved) keeps the turn here only
    onTurn: (index: number, turn: number) => {
      const rec = viewing.recording, f = p.files[index];
      setTurns((t) => ({ ...t, [`${rec}:${index}`]: turn }));
      if (f && keepTurn) void turnPaper({ recording: rec, index, name: f.name, turn: turn as 0 | 90 | 180 | 270 }).catch(() => undefined);
    },
  } : null;
  const split = !!view && docked === true;
  return (
    <PaperCtx.Provider value={{ shown: view ? shown : null, papers, close: () => leave(() => setViewing(null)),
      open: (recording, start, focus) => { const go = () => setViewing({ recording, start: focus ? focus.file : start, focus }); if (recording === viewing?.recording) go(); else leave(go); } }}>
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

/** With a paper open, a Log table shows only that paper's rows (Beda 16-12: the paper's rows on screen, never under
 *  other rows), and its Total row offers every row back; another paper opened shows its own again. */
export function usePaperOnly<T>(all: readonly T[], recOf: (r: T) => number | null | undefined) {
  const open = useShownPaper();
  // the rows narrow a moment after the paper opens: a double click on a row (its first click opens the paper) lands on
  // the row it started on, not on the row that moved under the pointer
  const [shown, setShown] = useState(open);
  useEffect(() => {
    if (open === shown) return;
    const t = window.setTimeout(() => setShown(open), open === null ? 0 : 450);
    return () => window.clearTimeout(t);
  }, [open, shown]);
  const [every, setEvery] = useState<number | null>(null);
  // a paper with no row on this tab shows none (Beda 16-12: never the whole day under an open paper)
  const has = shown !== null && all.some((r) => recOf(r) !== shown);
  const only = has && every !== shown;
  const rows = only ? all.filter((r) => recOf(r) === shown) : all;
  const toggle = has
    ? <button type="button" className="hd-btn hd-btn-quiet ms-2" data-own-click="" onClick={() => setEvery(only ? shown : null)}>{only ? `Show all ${all.length} rows` : "Only this paper's rows"}</button>
    : null;
  /** the empty table's words while the paper's rows are all it shows */
  const none = only && !rows.length ? <span className="text-muted">No row of this paper here.{toggle}</span> : null;
  return { rows, only, toggle, none };
}
