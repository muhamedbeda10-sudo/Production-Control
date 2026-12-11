"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Badge, IconTag } from "@/components/Badge";
import { IconButton } from "@/components/primitives";
import { saveUserPref } from "@/app/prefs/actions";
import type { UserPrefKey } from "@/lib/domain/userPrefs";
import { holdLabel, type HoldView } from "@/lib/domain/hold";
import { formatPercent } from "@/lib/domain/format";

// The pieces both Plan Trackers (transformers and LV panels) read a sheet
// with: the columns each person keeps on their account, the header arrows
// that fold a run of columns, the frozen identifiers and the stage cells'
// quiet states. Display only — no figure is computed here.

/** A frozen column's place: its left edge and width (see .stick in globals.css). */
export const stickAt = (left: number, w: number) => ({ "--stick-left": `${left}rem`, "--stick-w": `${w}rem` }) as React.CSSProperties;

/** One of the person's view settings, kept on their ACCOUNT (UserPref) — so
 *  it follows them to any computer, and two people sharing one keep their
 *  own. The page hands the saved value in; a change shows at once and is
 *  saved behind it. A setting this account never saved but this browser
 *  still holds (from before settings moved to the account) is carried over
 *  once, so nobody loses their sheet. */
export function useAccountPref(key: UserPrefKey, initial: string | null | undefined): [string | null, (v: string) => void] {
  const [value, setValue] = useState<string | null>(initial ?? null);
  // saves go out one after another, so a quick run of clicks lands in order
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const save = (v: string) => {
    setValue(v);
    queue.current = queue.current.then(() => saveUserPref({ key, value: v })).catch(() => undefined);
  };
  useEffect(() => {
    if (initial !== null && initial !== undefined) return;
    let local: string | null = null;
    try { local = localStorage.getItem(key); } catch { /* storage blocked */ }
    if (!local) return;
    const carried = local;
    void saveUserPref({ key, value: carried }).then((r) => {
      if (!r.ok) return;
      setValue(carried);
      try { localStorage.removeItem(key); } catch { /* storage blocked */ }
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return [value, save];
}

/** A set of keys kept on the account (folded or hidden components, hidden stages). */
export function useAccountSet(key: UserPrefKey, initial: string | null | undefined): [Set<string>, (k: string) => void] {
  const [raw, save] = useAccountPref(key, initial);
  const set = useMemo(() => new Set((raw ?? "").split(",").filter(Boolean)), [raw]);
  const toggle = (k: string) => {
    const next = new Set(set);
    if (next.has(k)) next.delete(k); else next.add(k);
    save([...next].join(","));
  };
  return [set, toggle];
}

/** The columns a saved value shows ("v<version>|key,key"): none saved, the
 *  defaults; saved before a version that brought columns, those as well.
 *  `always` are the columns no fold arrow reaches: they show whatever an
 *  older save says, so none is left hidden with no way back (the table
 *  head's own chooser hides those now). */
export function shownColumns(raw: string | null, defaults: readonly string[], added: readonly (readonly string[])[] = [], always: readonly string[] = []): Set<string> {
  const m = raw ? /^v(\d+)\|(.*)$/.exec(raw) : null;
  const set = new Set(m ? m[2].split(",").filter(Boolean) : defaults);
  if (m) for (const keys of added.slice(Math.max(0, Number(m[1]) - 1))) for (const k of keys) set.add(k);
  for (const k of always) set.add(k);
  return set;
}

/** The columns shown, kept on the account — each person's own sheet. Nothing
 *  saved yet reads as the defaults. `added` are the columns a later version
 *  of the sheet brought, one list per version after the first: a value saved
 *  before them shows them too, so a new column is never hidden from whoever
 *  had picked their columns already. `always` are the columns the band's
 *  fold arrows do not reach — always drawn (see shownColumns). */
const NONE: readonly never[] = [];
export function useColumns<K extends string>(key: UserPrefKey, initial: string | null | undefined, defaults: readonly K[], added: readonly (readonly K[])[] = NONE, always: readonly K[] = NONE) {
  const [raw, saveRaw] = useAccountPref(key, initial);
  const version = added.length + 1;
  const shown = useMemo(() => shownColumns(raw, defaults, added, always), [raw, defaults, added, always]);
  const save = (next: Set<string>) => saveRaw(`v${version}|${[...next].join(",")}`);
  const isOn = (k: K) => shown.has(k);
  const setOn = (keys: K[], on: boolean) => {
    const next = new Set(shown);
    for (const k of keys) { if (on) next.add(k); else next.delete(k); }
    save(next);
  };
  // the header arrows open and close a run of columns at once
  const anyOn = (g: K[]) => g.some(isOn);
  const toggle = (g: K[]) => setOn(g, !anyOn(g));
  return { isOn, setOn, anyOn, toggle };
}

/** A header that folds the columns beside it: its label, then › (folded) or
 *  ‹ (open). `back` points the arrow the other way, for a group that opens
 *  to the label's left. */
export function FoldButton({ open, onClick, label, title, back = false }: { open: boolean; onClick: () => void; label: string; title: string; back?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={open}
      className="print-as-text inline-flex min-h-6 items-center gap-1 rounded px-1 py-0.5 uppercase hover:bg-surface-3"
      title={title}
    >
      {back && <ChevronRight size={12} className={`shrink-0 transition-transform ${open ? "" : "rotate-180"}`} aria-hidden />}
      {label}
      {!back && <ChevronRight size={12} className={`shrink-0 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />}
    </button>
  );
}

/** The chevron that opens a BOM's group of MOs: the row opens on a click,
 *  this is its keyboard way in (UI2-9). It prints as the arrow it shows. */
export function GroupChevron({ open, count, bom, onToggle }: { open: boolean; count: number; bom: string; onToggle: () => void }) {
  return (
    <IconButton
      icon={<ChevronRight size={14} className={open ? "rotate-90" : ""} aria-hidden />}
      aria-expanded={open}
      label={`${open ? "Fold" : "Show"} the ${count} MOs of ${bom}`}
      className="print-as-text shrink-0 -my-1"
      onClick={(e) => { e.stopPropagation(); onToggle(); }}
    />
  );
}

/** Where a stage cell stands against what the order needs of it — the class
 *  that gives it its quiet wash. */
export function stageState(value: number, target: number, held: boolean): string {
  if (held || value <= 0) return "stage-idle"; // nothing yet: an empty cell
  if (target > 0 && value >= target) return "stage-done"; // quiet, in the success ink
  return "stage-part"; // started, not finished: the warning ink, what is left in the tooltip
}

/** A hairline of how far an unfinished stage is — under the number, never
 *  instead of it. Drawn as the cell's own background (see .stage-meter in
 *  globals.css), so nothing positioned can slide over the frozen columns. */
export function meterStyle(value: number, target: number): React.CSSProperties | undefined {
  if (target <= 0 || value <= 0 || value >= target) return undefined;
  return { "--meter": Math.min(1, value / target) } as React.CSSProperties;
}

/** A stage cell's words: how far it is, for its tooltip. */
export function stageWords(value: number, target: number): string {
  const left = Math.max(0, target - value);
  return value <= 0 ? `nothing yet of ${target}` : left > 0 ? `${value} of ${target} — ${left} left` : `all ${target} done`;
}

/** Achievement: the figure in its status colour — no filled cell. */
export function AchCell({ ach }: { ach: number | null }) {
  const color = ach === null ? "var(--muted)" : ach >= 1 ? "var(--ok-fg)" : ach >= 0.5 ? "var(--foreground)" : "var(--warn-fg)";
  return (
    <td className="p-2 text-center font-semibold tabnum" style={{ color }}>
      {formatPercent(ach)}
    </td>
  );
}

/** A Closed column's cell, read-only, in plum (.closeout-col): what is closed
 *  of `of`, a hairline under it, empty at 0; with `href`, a link to the
 *  order's rows on the Close-out log. The trackers' three Closed columns —
 *  monthly, LV, weekly — all draw it here. */
export function CloseoutCell({ value, of, label, href, className = "" }: { value: number; of: number; label: string; href?: string; className?: string }) {
  const meter = meterStyle(value, of);
  const over = value > of ? ` — ${value - of} more than the plan` : "";
  const words = `Closed · ${label}: ${stageWords(value, of)}${over}`;
  return (
    <td className={`stage-cell closeout-col ${of > 0 && value >= of ? "closeout-full" : ""} ${meter ? "stage-meter" : ""} text-center tabnum ${className}`} style={meter} title={words}>
      {value <= 0 ? "" : href ? (
        <Link href={href} onClick={(e) => e.stopPropagation()} className="print-as-text hover:underline" aria-label={words}>{value}</Link>
      ) : value}
    </td>
  );
}


/** ⏸️ A held row wears ONE quiet wash end to end and a warn stripe on its
 *  first cell: it reads as paused at a glance without flooding the sheet,
 *  and its stage numbers step back (no progress colours on a paused order). */
export const HOLD_TINT = "var(--hold-row)";
export const HOLD_EDGE = { boxShadow: "inset 3px 0 0 var(--warn-fg)" };
/** The frozen BOM column's width in rem — wider when MO is hidden, as it then
 *  carries the order's marks — and Required's after it. */
export const BOM_W = 7.5;
export const BOM_W_ALONE = 14;
export const REQ_W = 7;
/** The sheet's keys in words, under its cards: what the outlined cell means and where a row's actions are — said on
 *  screen, not only in the cells' tooltips, which a touch screen never shows (audit UI-22, UI-19). */
export function TrackerLegend() {
  return (
    <p className="tracker-legend no-print">
      <span><i className="legend-bn" aria-hidden /> outlined: the stage holding the order back</span>
      <span><b aria-hidden>⋯</b> or right-click a row: its trace, drawing &amp; nesting, history</span>
    </p>
  );
}


/** Urgent or on hold, beside an order's code: the mark as an icon, its words
 *  in the tooltip; a merged row adds how many of its MOs carry it. */
export function RowMark({ kind, title, label, count }: { kind: "urgent" | "hold"; title: string; label?: string; count?: number | string }) {
  return (
    <span className={`inline-flex items-center gap-0.5 font-bold tabnum text-xs ${kind === "urgent" ? "text-bad-fg" : "text-warn-fg"}`}>
      <IconTag kind={kind} title={title} label={label} />
      {count != null && <span>{count}</span>}
    </span>
  );
}

/** A held order's pause icon: why, who and since when in its tooltip — and
 *  the reason on paper, where there is no tooltip. */
export function HoldMark({ hold }: { hold: HoldView }) {
  return <RowMark kind="hold" title={holdLabel(hold)} label={`On hold${hold.holdNote ? ` · ${hold.holdNote}` : ""}`} />;
}

/** Why an order still reads Open — how it is closed. */
const CLOSES_BY_HAND = "Open — right-click the row to close it once it is finished";

/** The Status column's cell, on an MO row and on a merged row alike: the
 *  state only. Closing and reopening live on right-click — so the cell holds no button. */
export function StatusCell({ closed, cancelled = false, openLabel = "Open", openTitle = CLOSES_BY_HAND }: {
  closed: boolean; cancelled?: boolean; openLabel?: string; openTitle?: string;
}) {
  return (
    <td className="p-2 text-center no-print whitespace-nowrap">
      {cancelled
        ? <Badge tone="warning" title={CANCELLED_TITLE}>Cancelled</Badge>
        : closed
        ? <Badge className="opacity-70" title="Right-click the row to reopen">Closed</Badge>
        : <Badge title={openTitle}>{openLabel}</Badge>}
    </td>
  );
}
/** What a Cancelled order's status says on hover (#400). */
export const CANCELLED_TITLE = "Quantity 0: the order is cancelled (Plan orders › One order); why is in its Change history";

/** A merged row's Status cell, in words: how many of its orders are still
 *  open, once some have closed. */
export function groupStatusWords(closed: number, total: number) {
  return closed
    ? { openLabel: `Open ${total - closed}/${total}`, openTitle: `${closed} of ${total} closed — right-click the row to close the rest` }
    : {};
}
