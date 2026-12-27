"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "hadi-ui";
import { closePhoto, markReviewed, putBackQuality, rowRight } from "@/app/records/actions";
import { undoFixes, type Change } from "@/components/logChange";
import { componentName } from "@/lib/domain/componentName";
import { formatFigure } from "@/lib/domain/format";
import { EXTRA_KINDS } from "@/lib/tracking/extraWork";
import type { PageDay } from "@/lib/domain/pageDay";
import type { RecordsFeed } from "@/lib/server/recordsPage";
import { lookKindOf, openReasons, RIGHT_SAID, rightFor, rightMark, type Reviewed } from "@/lib/tracking/logReview";
import type { AttEntry, LogEntry } from "@/lib/tracking/recordingLog";
import type { PhotoSet } from "./Photo";

// The rows of a day as every view of Records reads them: the shift picked, the answers given on this visit, the photos'
// review marks, and what each photo holds.

const CLOSED = "Nothing on this photo asks any more: it is marked reviewed";
const NOT_REACHED = "Not saved: check your connection and try again.";
export const isExtra = (e: LogEntry) => e.extra !== undefined;
export const whatOf = (e: LogEntry) => `${formatFigure(e.qty ?? 0)} ${componentName(e.part) || "units"} at ${e.stage || "no stage"}`;
export const rowsOf = (n: number) => `${formatFigure(n)} ${n === 1 ? "row" : "rows"}`;

/** What undoes a change just saved (Ctrl + Z): a fix fixed back, a void put back, a put back voided again. */
export function undoOf(c: Change): Change | null {
  if ("undo" in c && c.undo) return null;
  if (c.kind === "fix") return { kind: "fixes", rows: [c.row], fixes: undoFixes([c.row], c.saved), undo: true };
  if (c.kind === "fixes") return { kind: "fixes", rows: c.rows, fixes: undoFixes(c.rows, c.saved), undo: true };
  // rows that were of several kinds go back one by one, from the menu
  if (c.kind === "extra") { const { saved } = c, to = EXTRA_KINDS.find((k) => c.rows.every((r) => r.kind === k)); return to && saved ? { kind: "extra", rows: c.rows.map((r) => ({ id: r.id, kind: saved })), what: c.what, to, undo: true } : null; }
  if (c.kind === "void") return { kind: "restore", ids: c.ids, what: c.what, undo: true };
  return { kind: "void", ids: c.ids, what: c.what, reason: "Undo of a put back", undo: true };
}

/** The photos' review marks: as the server has them, and what this visit set until it says so itself. */
export function useMarks(kept: Record<number, Reviewed>) {
  const [marks, setMarks] = useState<Record<number, Reviewed | null>>({}), [error, setError] = useState(""), [said, setSaid] = useState(kept);
  // the page read again: what the server says stands, a mark a change took off too
  if (said !== kept) { setSaid(kept); setMarks({}); }
  const reviewed = useMemo(() => {
    const out: Record<number, Reviewed | undefined> = { ...kept };
    for (const [id, m] of Object.entries(marks)) out[Number(id)] = m ?? undefined;
    return out;
  }, [kept, marks]);
  const mark = (recording: number, on: boolean) => {
    const was = reviewed[recording] ?? null;
    setMarks((m) => ({ ...m, [recording]: on ? { at: new Date().toISOString(), by: "you" } : null }));
    void markReviewed({ recording, on }).catch(() => ({ ok: false as const, error: NOT_REACHED })).then((r) => {
      setError(r.ok ? "" : r.error);
      if (!r.ok) setMarks((m) => ({ ...m, [recording]: was }));
    });
  };
  return { reviewed, mark, setMarks, error, setError };
}

export function useRecords(feed: RecordsFeed, d: PageDay) {
  const router = useRouter(), toast = useToast();
  const { reviewed, mark, setMarks, error, setError } = useMarks(feed.reviewed), [right, setRight] = useState<ReadonlySet<string>>(new Set());
  const rows = useMemo(() => [...feed.entries, ...feed.extra].filter((e) => d.shift === "full" || e.shift.toLowerCase() === d.shift)
    .map((e) => (right.size && e.review?.length ? { ...e, review: openReasons(e, right) } : e))
    .sort((a, b) => b.day.localeCompare(a.day)), [feed.entries, feed.extra, d.shift, right]);
  // a photo a person marked reviewed is checked: its rows wait for nobody
  const needsLook = (e: LogEntry) => !e.voided && !!e.review?.length && !(e.recording !== null && reviewed[e.recording]);

  const photos = useMemo(() => {
    const by: Record<number, PhotoSet> = {}, n = new Map<number, { rows: number; att: number; voided: number }>();
    const add = (e: LogEntry | AttEntry, k: "rows" | "att") => {
      if (e.recording === null) return;
      by[e.recording] ??= { files: feed.files[e.recording] ?? [], text: feed.texts[e.recording], by: e.by, at: e.at };
      const c = n.get(e.recording) ?? { rows: 0, att: 0, voided: 0 };
      c[e.voided ? "voided" : k]++;
      n.set(e.recording, c);
    };
    for (const e of [...feed.entries, ...feed.extra]) add(e, "rows");
    for (const e of feed.att) add(e, "att");
    for (const [id, c] of n) by[id].holds = [c.rows && rowsOf(c.rows), c.att && `${formatFigure(c.att)} attendance`, c.voided && `${formatFigure(c.voided)} voided`].filter(Boolean).join(", ");
    return by;
  }, [feed]);
  /** The photos in the order the rows show them. */
  const order = useMemo(() => [...new Set(rows.map((e) => e.recording).filter((x): x is number => x !== null))], [rows]);

  const closed = (recording: number | null) => { if (recording !== null) { setMarks((m) => ({ ...m, [recording]: { at: new Date().toISOString(), by: "you" } })); toast(CLOSED); } };
  /** The row is right as recorded; when it was the photo's last question the photo is reviewed. */
  const sayRight = (e: LogEntry) => {
    const say = rightFor(lookKindOf(e));
    if (!say) return;
    const key = rightMark(say, e);
    setRight((s) => new Set(s).add(key));
    void rowRight({ id: e.id, say }).catch(() => ({ ok: false as const, error: NOT_REACHED })).then((r) => {
      setError(r.ok ? "" : r.error);
      if (r.ok) {
        const photo = r.data.closed;
        if (photo !== null) setMarks((m) => ({ ...m, [photo]: { at: new Date().toISOString(), by: "you" } }));
        toast(photo === null ? `${RIGHT_SAID[say].button}: kept` : CLOSED, { undo: () => void takeBack(key, photo) });
      } else setRight((s) => { const n = new Set(s); n.delete(key); return n; });
    });
  };
  /** The answer just given is taken back: the row asks again, and the photo it closed is open again. */
  const takeBack = async (key: string, photo: number | null) => {
    const r = await putBackQuality({ marks: [key] }).catch(() => ({ ok: false as const, error: NOT_REACHED }));
    setError(r.ok ? "" : r.error);
    if (!r.ok) return;
    setRight((s) => { const n = new Set(s); n.delete(key); return n; });
    if (photo !== null) mark(photo, false);
  };
  /** After a fix: the page reads again, and a photo whose last question it answered is reviewed (R011). A row that asked
   *  nothing answers nothing: its photo waits for a person as before. */
  const afterChange = async (c: Change) => {
    const fixed = "undo" in c && c.undo ? [] : c.kind === "fix" ? [c.row] : c.kind === "fixes" ? c.rows : [];
    const ofPhoto = new Map(fixed.filter(needsLook).map((e) => [e.recording, e.id]));
    const answers = await Promise.all([...ofPhoto.values()].map((id) => closePhoto({ id }).catch(() => null)));
    router.refresh();
    if (answers.some((r) => r?.ok && r.data.closed !== null)) toast(CLOSED);
  };
  const sayOf = (e: LogEntry) => { const say = rightFor(lookKindOf(e)); return say ? RIGHT_SAID[say].button : null; };
  return { rows, reviewed, needsLook, photos, order, mark, sayRight, sayOf, afterChange, error };
}
export type Records = ReturnType<typeof useRecords>;
