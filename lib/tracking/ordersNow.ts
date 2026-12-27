// Which orders are being worked on, and which are finished (Beda 27-12, #1324): the day's own paper rows by the order the
// engine placed them on, and the orders with every unit made, by the day they came to be so. No figure of its own. Pure.
import { HELD_LABEL, toDeliver, type BoardRow } from "@/lib/domain/orderBoard";
import type { CallRow } from "@/lib/domain/orderCalls";
import type { ProductLine } from "@/lib/domain/lines";
import { inSheets, machineName } from "./machineDays";
import { recordedPieces } from "@/lib/domain/rules/partNumbers";
import type { LogEntry } from "./recordingLog";

/** One machine's (or a station's that writes no machine) pieces on an order that day. */
export interface WorkBy { stage: string; machine: string; pieces: number }
export interface WorkingRow extends Pick<CallRow, "key" | "mo" | "bom" | "soi" | "customer" | "line" | "type" | "due" | "daysLate" | "left" | "required" | "urgent"> {
  work: WorkBy[]; pieces: number;
  /** Whole units of it finished that day, in the shift asked. */ made: number;
  /** The station it needs next, in words, and what holds it there; "Finished" once nothing is left. */
  next: string; holds: string;
}
/** A day's pieces that stand on no one order: what a line's paper wrote for a part of several, a welding step, extra work. */
export interface OffOrder { line: ProductLine; why: "waiting" | "step" | "outside" | "already" | "nothing"; pieces: number }

/** Why they stand on none, after "12 pieces". */
export const OFF_LABEL: Record<OffOrder["why"], string> = { waiting: "wait for another part of their unit", step: "are a step inside welding or blasting", outside: "are over the orders or other work", already: "are counted by another paper", nothing: "stand on no order" };

type Row = Pick<LogEntry, "line" | "stage" | "machine" | "qty" | "partsNo" | "part" | "note" | "placedMo" | "placedOn" | "went" | "voided" | "extra">;
const up = (s: string) => s.trim().toUpperCase();

/** The pieces of each row by the order they went on: a row on several orders is parted by the units the engine placed on
 *  each (as R021 parts a row between its orders and what is over them), losing no piece. */
export function workByOrder(rows: readonly Row[], known: ReadonlySet<string>): { by: Map<string, WorkBy[]>; off: OffOrder[] } {
  const by = new Map<string, Map<string, WorkBy>>(), off = new Map<string, OffOrder>();
  const leave = (line: ProductLine, why: OffOrder["why"], pieces: number) => { if (pieces <= 0) return; const k = `${line}|${why}`, x = off.get(k) ?? { line, why, pieces: 0 }; x.pieces += pieces; off.set(k, x); };
  for (const r of rows) {
    if (r.voided) continue;
    if (r.extra !== undefined) { if (!inSheets(r)) leave(r.line, "outside", r.qty ?? 0); continue; }
    const all = recordedPieces(r) ?? r.qty ?? 0, outside = r.went?.outside ?? 0, on = all - outside;
    leave(r.line, "outside", outside);
    const to = (r.placedOn ?? (r.placedMo ? [{ mo: r.placedMo, units: null }] : [])).filter((p) => known.has(up(p.mo)));
    if (!to.length || on <= 0) { leave(r.line, r.went?.at === "waiting" || r.went?.at === "step" || r.went?.at === "already" ? r.went.at : "nothing", on); continue; }
    const units = to.reduce((n, p) => n + (p.units ?? 0), 0);
    let left = on;
    to.forEach((p, i) => {
      const n = i === to.length - 1 ? left : units > 0 ? Math.round((on * (p.units ?? 0)) / units) : Math.round(on / to.length);
      left -= n;
      const mine = by.get(up(p.mo)) ?? new Map<string, WorkBy>(), machine = machineName(r.machine), k = `${r.stage}|${machine.toLowerCase()}`, w = mine.get(k) ?? { stage: r.stage, machine, pieces: 0 };
      w.pieces += n;
      by.set(up(p.mo), mine.set(k, w));
    });
  }
  return { by: new Map([...by].map(([mo, m]) => [mo, [...m.values()].filter((w) => w.pieces > 0).sort((a, b) => b.pieces - a.pieces)])), off: [...off.values()] };
}

export type WorkedOrder = Omit<CallRow, "group" | "held"> & { held: BoardRow["held"]; made: number };
/** The orders the day's papers worked on: the late first, then the most pieces. */
export function workingRows(rows: readonly Row[], orders: readonly WorkedOrder[]): { rows: WorkingRow[]; off: OffOrder[] } {
  const { by, off } = workByOrder(rows, new Set(orders.map((o) => up(o.mo)))), seen = new Set<string>();
  const out = orders.flatMap((o): WorkingRow[] => {
    const work = by.get(up(o.mo)) ?? [];
    // an order on two months' plans is one row, its first
    if (!work.length || seen.has(up(o.mo))) return [];
    seen.add(up(o.mo));
    const done = o.held === "closed";
    return [{
      key: o.key, mo: o.mo, bom: o.bom, soi: o.soi, customer: o.customer, line: o.line, type: o.type, due: o.due, daysLate: o.daysLate, left: o.left, required: o.required, urgent: o.urgent,
      work, pieces: work.reduce((n, w) => n + w.pieces, 0), made: o.made, next: done ? "Finished" : HELD_LABEL[o.held], holds: done ? "" : o.holds,
    }];
  });
  return { rows: out.sort((a, b) => (b.daysLate ?? 0) - (a.daysLate ?? 0) || b.pieces - a.pieces || a.mo.localeCompare(b.mo)), off };
}

/** Which finished it is. A transformer is handed to Area 2 by the MTR; a panel or a box has no delivery on the MTR, so it
 *  is finished once every unit is made. */
export const FINISHED_KINDS = ["here", "handed", "made"] as const;
export type FinishedKind = (typeof FINISHED_KINDS)[number];
export const FINISHED_LABEL: Record<FinishedKind, string> = { here: "Made, Area 2 to take", handed: "Handed over", made: "Made" };
export type Closing = "closed" | "logged" | "none";
export const CLOSING_LABEL: Record<Closing, string> = { closed: "Closed on the ERP", logged: "On the closing log", none: "Not logged" };
export interface FinishedRow {
  key: string; mo: string; bom: string; soi: string; customer: string; line: ProductLine; type: string; months: string[]; units: number; due: string | null;
  kind: FinishedKind; /** Units not on the MTR yet; 0 where it says nothing of the line. */ here: number;
  /** The first recorded day with every unit made, and with every unit on the MTR. */ madeOn: string | null; handedOn: string | null;
  closing: Closing;
}
type Board = Pick<BoardRow, "mo" | "bom" | "soi" | "customer" | "months" | "required" | "left" | "due" | "held" | "cells">;
export interface FinishDays { /** All units made. */ made: ReadonlyMap<string, string>; /** The engine's Completed: supplied in full (a transformer), else made in full. */ completed: ReadonlyMap<string, string> }

/** An order as the stored days know it. */
export const finishKey = (mo: string, soi: string) => `${up(mo)}|${up(soi)}`;
/** The orders with nothing left to make: the newest finished first. */
export function finishedRows(orders: readonly (Board & { key: string; line: ProductLine; type: string })[], x: { days: FinishDays; closed: ReadonlyMap<string, { rows: number; done: number }> }): FinishedRow[] {
  const last = (r: FinishedRow) => r.handedOn ?? r.madeOn ?? "";
  return orders.filter((o) => o.required > 0 && o.left <= 0).map((o): FinishedRow => {
    const k = finishKey(o.mo, o.soi), log = x.closed.get(up(o.mo)), kind: FinishedKind = o.line !== "TR" ? "made" : o.held === "closed" ? "handed" : "here";
    return {
      key: o.key, mo: o.mo, bom: o.bom, soi: o.soi, customer: o.customer, line: o.line, type: o.type, months: o.months, units: o.required, due: o.due,
      kind, here: kind === "here" ? toDeliver(o) ?? 0 : 0, madeOn: x.days.made.get(k) ?? null, handedOn: kind === "handed" ? x.days.completed.get(k) ?? null : null,
      closing: !log?.rows ? "none" : log.done >= log.rows ? "closed" : "logged",
    };
  }).sort((a, b) => last(b).localeCompare(last(a)) || a.line.localeCompare(b.line) || a.mo.localeCompare(b.mo));
}
