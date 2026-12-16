// The number lock (H5 S0): a fingerprint of every figure the tracking engine gives for an inputs set, so that a
// REFACTOR of the engine can prove it changed nothing. For every recorded day (all of them, newest first) x the three
// shifts, every key of the engine's result gets a sha256 of its canonical JSON; the app's other entry points
// (logDays, monthsSort, PLAN) get one too. The Excel file's month and tie-out helpers (monthDash, chainCheck) are
// pinned by the Excel tests and, from H5 S4, cell by cell. Two locks of the same inputs must be identical on every key both keep.
// A RULE change shows here as a difference: it goes in its own PR with the figures before / after and its ADR.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { ENG, type PaperGaps, type TrackInputs, type TrackOutput } from "./engine";
import { ORDER_FIELDS, PLAN_LINE_ADDED } from "./engine/result";
import { inputsOfFile } from "./inputs";
import { SHIFTS } from "./days";

const LOCK_SHIFTS = SHIFTS.map((s) => s.engine);

/** The fingerprint of one inputs set: `runs["<day serial>|<shift>"][resultKey]` and `entry[name]` are sha256 (hex). */
export interface NumberLock {
  /** The engine's rules version the lock was taken with (information only: a refactor keeps it). */
  ver: string;
  /** Recorded days, newest first (ENG.logDays with no cap). */
  days: number[];
  runs: Record<string, Record<string, string>>;
  entry: Record<string, string>;
}

/**
 * Canonical text of a value: object keys sorted, and the values JSON would blur kept apart (undefined, NaN, Infinity,
 * -0, a hole in an array), so a refactor that turns '' into undefined or 0 into -0 shows.
 */
export function canonical(v: unknown): string {
  if (v === undefined) return "~u";
  if (v === null) return "null";
  if (typeof v === "number") return Object.is(v, -0) ? "~-0" : Number.isFinite(v) ? String(v) : `~${v}`;
  if (typeof v === "string") return JSON.stringify(v);
  if (typeof v === "boolean") return v ? "true" : "false";
  if (Array.isArray(v)) {
    const parts: string[] = [];
    for (let i = 0; i < v.length; i++) parts.push(i in v ? canonical(v[i]) : "~hole");
    return `[${parts.join(",")}]`;
  }
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
      .join(",")}}`;
  }
  return `~${typeof v}`;
}

/** sha256 (hex) of a value's canonical text: the fingerprint every lock keeps. */
export const sha = (v: unknown): string => createHash("sha256").update(canonical(v)).digest("hex");

/** The differences between two fingerprint maps of the same inputs: changed keys, and '<key>: missing' / '<key>: new'. */
export function diffHashes(before: Record<string, string>, after: Record<string, string>): string[] {
  const out: string[] = [];
  for (const k of [...new Set([...Object.keys(before), ...Object.keys(after)])].sort())
    if (before[k] !== after[k]) out.push(!(k in after) ? `${k}: missing` : !(k in before) ? `${k}: new` : k);
  return out;
}

/** A run's figures as the lock compares them: the app's result keys, and the MO figures also as the old Orders grid
 *  (`orders`: result.orders in its field order). */
export function comparedOutput(out: TrackOutput | Record<string, unknown>): Record<string, unknown> {
  const all: Record<string, unknown> = { ...out }, result = (out as Partial<TrackOutput>).result;
  if (result && !("orders" in all)) all.orders = result.orders.map((o) => ORDER_FIELDS.map((f) => o[f]));
  // the fields added since the lock was taken (#277): the same placement as the `placed` text it pins, by name; left out
  // until the lock is next re-taken (then pinned like the rest); placedLog.test.ts holds them equal to that text
  // and Paper gaps' `noAttendance` (#402): the gaps' own prodNoAtt list by name, which `gaps` pins (oldTracker.test.ts)
  // and the production report's figures by name (#802): the department, Machine Logs, Sources and MTR grids' own values, which
  // `dr`, `mc`, `src` and `mtr` pin (productionFigures.test.ts holds them equal)
  if (result) {
    const papers: Partial<PaperGaps> = { ...result.papers };
    delete papers.noAttendance;
    const rest: Partial<typeof result> = { ...result };
    delete rest.production;
    // and the plan lines' order cells added for the report's plan pages (#900)
    const plans = Object.fromEntries((Object.keys(result.plans) as (keyof typeof result.plans)[]).map((k) => [k, result.plans[k].map((l) => {
      const o: Record<string, unknown> = { ...l };
      for (const f of PLAN_LINE_ADDED[k]) delete o[f];
      return o;
    })]));
    all.result = { ...rest, plans, papers, logChecks: result.logChecks.map(({ check, line, placed }) => ({ check, line, placed })) };
  }
  return all;
}

function hashResult(out: TrackOutput): Record<string, string> {
  const all = comparedOutput(out);
  const h: Record<string, string> = {};
  for (const k of Object.keys(all).sort()) h[k] = sha(all[k]);
  return h;
}

/** An inputs file (.json or .json.gz): the engine's inputs, or a TrackRow export `{ meta, rows }` loaded as the app does. */
export function readInputsFile(file: string): TrackInputs {
  const buf = readFileSync(file);
  return inputsOfFile(JSON.parse((file.endsWith(".gz") ? gunzipSync(buf) : buf).toString("utf8")));
}

/** Take the lock of an inputs set with an engine (the app's by default): every recorded day x shift + the day as given. */
export function takeLock(inp: TrackInputs, eng: typeof ENG = ENG): NumberLock {
  const days = eng.logDays(inp, undefined, 1e9);
  const given = eng.computeAll(inp);
  const runs: NumberLock["runs"] = { [`as-given|${inp.rd}|${inp.shift}`]: hashResult(given) };
  for (const d of days)
    for (const shift of LOCK_SHIFTS) runs[`${d}|${shift}`] = hashResult(eng.computeAll({ ...inp, rd: d, shift }));
  const labels = Object.keys(given.dash.raw.byMon);
  const entry = {
    logDays: sha(days),
    logDaysToday: sha(eng.logDays(inp, typeof inp.rd === "number" ? inp.rd : undefined, 30)),
    monthsSort: sha(eng.monthsSort([...labels, "Jan-2027", "Nov-2026", "Dec-2026", "Oct-2026"])),
    PLAN: sha(eng.PLAN),
  };
  return { ver: eng.VER, days, runs, entry };
}

/**
 * Result keys deliberately dropped from the engine (no app reader): a key the lock had and the engine no longer gives
 * must be named here, so a missing figure never passes unnoticed.
 */
export const DROPPED_KEYS: readonly string[] = [
  // H5 S1: outputs of the sheet's own tabs (helper columns, lists, pick lists, report books) that no app code reads.
  "_calc", "fgt", "listsE", "lsx", "mof", "ms", "newCalc", "newKeys", "pick", "pr", "soi",
];

/**
 * Result keys added since the frozen B17 engine (H5 S3: what the screens read by name, built from the same figures): a
 * key a lock lacks and the engine now gives must be named here; once the stored lock is re-taken it is pinned like the rest.
 */
export const ADDED_KEYS: readonly string[] = ["result"];

/**
 * The differences between two locks, one line each ("<run> <key>"): a changed figure, a run or entry point one of them
 * lacks, a result key `before` gave on a run and `after` does not (unless it is in DROPPED_KEYS), and a key `after` gives
 * that `before` did not (unless it is in ADDED_KEYS).
 */
export function diffLocks(before: NumberLock, after: NumberLock): string[] {
  const out: string[] = [];
  if (canonical(before.days) !== canonical(after.days)) out.push("days: the recorded days differ");
  for (const [name, h] of Object.entries(before.entry)) if (after.entry[name] !== h) out.push(`entry ${name}`);
  for (const r of [...new Set([...Object.keys(before.runs), ...Object.keys(after.runs)])].sort()) {
    const a = before.runs[r], b = after.runs[r];
    if (!a || !b) { out.push(`${r}: run missing ${a ? "after" : "before"}`); continue; }
    for (const k of Object.keys(a))
      if (!(k in b)) { if (!DROPPED_KEYS.includes(k)) out.push(`${r} ${k}: no longer given`); }
      else if (a[k] !== b[k]) out.push(`${r} ${k}`);
    for (const k of Object.keys(b)) if (!(k in a) && !ADDED_KEYS.includes(k)) out.push(`${r} ${k}: new`);
  }
  return out;
}
