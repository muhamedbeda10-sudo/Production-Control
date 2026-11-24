// A Floor line's history: the records its department made on it — who typed
// each, when, how many pieces, on which order and for which day and shift.
//
// The records are the Daily log's own rows (the ledger), so the list is whole
// from the first record ever made. What the audit log knows on top — it began
// later — is marked on them: a record changed since it was typed (a figure
// taken back, a day corrected), and a record deleted since, which is listed
// struck through with who deleted it. Pure — the rows come from
// lib/server/floorHistory.ts.

import { isDept, isItem } from "./constants";
import { auditLine, auditMoment, type AuditRow } from "./audit";
import { LINE_PARAM, isProductLine, type ProductLine } from "./lines";
import { LV_PRESS, isLvFloorStage } from "./lv";
import { LV_ITEMS, lvLedgerKeys } from "./meterBox";
import { shiftNameOf, type ShiftName } from "./recordingSlot";

/** The line a history is asked for: a department's (a panel stage's) records
 *  of one component (the panel, one of its parts) on the line's orders. */
export interface FloorHistoryScope {
  line: ProductLine;
  dept: string;
  item: string;
  mos: string[];
}

/** The orders one line may name, and the records one history lists. */
export const FLOOR_HISTORY_MAX_MOS = 200;
export const FLOOR_HISTORY_READ = 400;
const MAX_MO = 80;

/** A request's scope, checked — null when it names no Floor line. */
export function floorHistoryScope(q: { line: unknown; dept: unknown; item: unknown; mos: readonly unknown[] }): FloorHistoryScope | null {
  if (!isProductLine(q.line) || typeof q.dept !== "string" || typeof q.item !== "string") return null;
  const known = q.line === "LV" ? (isLvFloorStage(q.dept) || q.dept === LV_PRESS) && LV_ITEMS.includes(q.item) : (isDept(q.dept) || q.dept === "Delivered") && isItem(q.item);
  if (!known) return null;
  const mos = [...new Set(q.mos.map((m) => (typeof m === "string" ? m.trim() : "")).filter(Boolean))];
  if (mos.length === 0 || mos.length > FLOOR_HISTORY_MAX_MOS || mos.some((m) => m.length > MAX_MO)) return null;
  return { line: q.line, dept: q.dept, item: q.item, mos };
}

/** The scope as the history's address carries it. */
export function floorHistoryQuery(s: FloorHistoryScope): string {
  const qs = new URLSearchParams({ [LINE_PARAM]: s.line, dept: s.dept, item: s.item });
  for (const mo of s.mos) qs.append("mo", mo);
  return qs.toString();
}

const TR_PAGE: Record<string, string> = { Cut: "/worklist/cut", Welding: "/worklist/welding", ShotBlast: "/worklist/shotblast", Painting: "/worklist/painting", Delivered: "/worklist/delivered" };
const LV_PAGE: Record<string, string> = { Punching: "/worklist/punching", [LV_PRESS]: "/worklist/punching", Bending: "/worklist/bending", Painting: "/worklist/painting" };

/** The Floor page the line stands on: whoever sees that page reads its history. */
export function floorPagePath(s: Pick<FloorHistoryScope, "line" | "dept">): string | null {
  return (s.line === "LV" ? LV_PAGE : TR_PAGE)[s.dept] ?? null;
}

/** The ledger rows a line's figure is made of: its own item at its
 *  department — and, on a panel's part, the whole unit's rows, each counting
 *  as many pieces as one unit takes of the part (lvLedgerKeys). */
export function floorHistoryKeys(s: Pick<FloorHistoryScope, "line" | "dept" | "item">): [item: string, dept: string, times: number][] {
  return s.line === "LV" && (isLvFloorStage(s.dept) || s.dept === LV_PRESS) ? lvLedgerKeys(s.item, s.dept) : [[s.item, s.dept, 1]];
}

/** A Daily log row, as the history reads it. */
export interface FloorLedgerRow {
  id: number;
  createdAtISO: string;
  dayISO: string;
  shift: string | null;
  dept: string;
  item: string;
  mo: string | null;
  qty: number;
  by: string | null;
  source: string;
  note: string | null;
  /** The machine it came off, when it was recorded on a machine card. */
  machine: string | null;
}

/** Who did something to a record since it was typed, and when. */
export interface FloorRecordMark {
  by: string;
  atISO: string;
}

/** One record of the line, as the history lists it. */
export interface FloorRecord {
  id: number;
  /** When it was typed. */
  atISO: string;
  /** The day and shift its pieces count on. */
  dayISO: string;
  shift: ShiftName | null;
  mo: string;
  /** Its pieces on this line, as it stands now (a deleted one: as it was) — a
   *  minus is a figure taken back. */
  qty: number;
  /** Who typed it — "" when the row names nobody (an import, an old row). */
  by: string;
  /** Where it was typed: the Floor page, the Plan Tracker, a machine card… */
  from: string;
  note: string;
  /** Changed since it was typed — the last change, and what it changed, in words. */
  edited: (FloorRecordMark & { what: string }) | null;
  /** Deleted since — it counts no more. */
  removed: FloorRecordMark | null;
}

const SOURCE_LABEL: Record<string, string> = {
  floor: "Floor page", tracker: "Plan Tracker", worklist: "Worklist", photo: "Photo (AI)", sheet: "Daily report (Excel)", manual: "Daily log", import: "Import", return: "Return",
  mtr: "Transfer (MTR)", split: "Shot Blast split", seed: "Opening figure", reallocation: "Moved between orders",
};

/** Where a record was typed: its machine when it came off a machine card. */
export function floorRecordFrom(source: string, machine: string | null): string {
  if (machine) return `Machine ${machine}`;
  return SOURCE_LABEL[source] ?? (source ? source[0].toUpperCase() + source.slice(1) : "—");
}

/** The audit log keeps a moment with as many fraction digits as it has: read
 *  back as every other moment is written, so the records sort together. */
function utc(v: string, fallback: string): string {
  const at = new Date(auditMoment(v));
  return Number.isNaN(at.getTime()) ? fallback : at.toISOString();
}
const text = (r: Record<string, unknown> | null, k: string) => (r && typeof r[k] === "string" ? (r[k] as string) : "");

/** The columns whose change is worth a mark — a note alone is not. */
const MARKED = ["qty", "date", "shift", "mo", "item", "dept", "bom"];

function record(scope: FloorHistoryScope, row: FloorLedgerRow, times: number): FloorRecord {
  // a whole unit's row on a part's line counts for each of its pieces
  const whole = row.item !== scope.item;
  const unit = whole ? `Typed on the whole unit's row${times !== 1 ? ` — ${row.qty} × ${times} a unit` : ""}` : "";
  return {
    id: row.id, atISO: row.createdAtISO, dayISO: row.dayISO, shift: shiftNameOf(row.shift), mo: row.mo ?? "",
    qty: row.qty * times, by: (row.by ?? "").trim(), from: floorRecordFrom(row.source, row.machine),
    note: [unit, (row.note ?? "").trim()].filter(Boolean).join(" · "), edited: null, removed: null,
  };
}

/** A deleted row as the audit log kept it — null when it is not a row of the line. */
function deletedRow(a: AuditRow): FloorLedgerRow | null {
  const b = a.before;
  const id = Number(a.rowId);
  if (!b || !Number.isInteger(id) || typeof b.qty !== "number") return null;
  const day = text(b, "date").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  return {
    id, createdAtISO: utc(text(b, "createdAt"), a.atISO), dayISO: day, shift: text(b, "shift") || null,
    dept: text(b, "dept"), item: text(b, "item"), mo: text(b, "mo") || null, qty: b.qty, by: text(b, "createdBy") || null,
    source: text(b, "source"), note: text(b, "note") || null, machine: null,
  };
}

/** The line's records, the newest first: the Daily log's rows of the line,
 *  each marked with its last change, and the rows deleted since the audit
 *  log began. `audits`: the log's updates and deletions of Daily log rows. */
export function floorRecords(scope: FloorHistoryScope, rows: readonly FloorLedgerRow[], audits: readonly AuditRow[]): FloorRecord[] {
  const keys = floorHistoryKeys(scope);
  const mos = new Set(scope.mos);
  const timesOf = (r: Pick<FloorLedgerRow, "item" | "dept" | "mo">) =>
    (r.mo && mos.has(r.mo) ? keys.find(([item, dept]) => item === r.item && dept === r.dept)?.[2] : undefined);
  const out = new Map<number, FloorRecord>();
  for (const r of rows) {
    const times = timesOf(r);
    if (times !== undefined) out.set(r.id, record(scope, r, times));
  }
  // the newest change first, so the first one met on a row is its last
  const log = audits.filter((a) => a.table === "HandoverEntry").sort((x, y) => y.atISO.localeCompare(x.atISO) || y.id - x.id);
  for (const a of log) {
    const id = Number(a.rowId);
    const live = out.get(id);
    const who = a.actorName ?? "Not named";
    if (a.action === "update") {
      if (!live || live.removed || live.edited || !a.changed.some((c) => MARKED.includes(c))) continue;
      const what = auditLine(a).changes.filter((c) => c.label !== "Note").map((c) => `${c.label} ${c.from} → ${c.to}`).join(" · ");
      live.edited = { by: who, atISO: a.atISO, what };
    } else if (a.action === "delete" && !live) {
      // a row put back since is in the Daily log again, and listed from there
      const row = deletedRow(a);
      const times = row ? timesOf(row) : undefined;
      if (row && times !== undefined) out.set(id, { ...record(scope, row, times), removed: { by: who, atISO: a.atISO } });
    }
  }
  return [...out.values()].sort((x, y) => y.atISO.localeCompare(x.atISO) || y.id - x.id);
}

/** What the records add up to: the pieces that stand (the deleted left out),
 *  how many records made them, and who recorded how much — the most first. */
export function floorHistoryTotals(records: readonly FloorRecord[]): { pieces: number; records: number; people: { name: string; pieces: number }[] } {
  const live = records.filter((r) => !r.removed);
  const by = new Map<string, number>();
  for (const r of live) if (r.by) by.set(r.by, (by.get(r.by) ?? 0) + r.qty);
  return {
    pieces: live.reduce((s, r) => s + r.qty, 0),
    records: live.length,
    people: [...by].map(([name, pieces]) => ({ name, pieces })).sort((a, b) => b.pieces - a.pieces || a.name.localeCompare(b.name)),
  };
}
