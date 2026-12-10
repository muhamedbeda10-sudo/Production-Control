// The number lock (H5 S0): a fingerprint of every figure the tracking engine gives for an inputs set, so that a
// REFACTOR of the engine can prove it changed nothing. For every recorded day (all of them, newest first) x the three
// shifts, every key of the engine's result gets a sha256 of its canonical JSON; the app's other entry points
// (logDays, monthsSort, PLAN) get one too. Two locks of the same inputs must be identical on every key both keep.
// A RULE change shows here as a difference: it goes in its own PR with the figures before / after and its decision row.
import { createHash } from "node:crypto";
import { ENG, type TrackInputs } from "./engine";

export const LOCK_SHIFTS = ["Shift: Day + Night", "Shift: Day", "Shift: Night"] as const;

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

export const sha = (v: unknown): string => createHash("sha256").update(canonical(v)).digest("hex");

/** Every key of one result, hashed. */
export function hashResult(out: Record<string, unknown>): Record<string, string> {
  const h: Record<string, string> = {};
  for (const k of Object.keys(out).sort()) h[k] = sha(out[k]);
  return h;
}

/** Take the lock of an inputs set: every recorded day x the three shifts, plus the stored day and shift as given. */
export function takeLock(inp: TrackInputs, eng: typeof ENG = ENG): NumberLock {
  const ENG = eng;
  const days = ENG.logDays(inp, undefined, 1e9);
  const runs: NumberLock["runs"] = {};
  runs[`as-given|${inp.rd}|${inp.shift}`] = hashResult(ENG.computeAll(inp));
  for (const d of days)
    for (const shift of LOCK_SHIFTS) runs[`${d}|${shift}`] = hashResult(ENG.computeAll({ ...inp, rd: d, shift }));
  const labels = Object.keys((ENG.computeAll(inp) as { dash?: { raw?: { byMon?: object } } }).dash?.raw?.byMon ?? {});
  const entry = {
    logDays: sha(days),
    logDaysToday: sha(ENG.logDays(inp, typeof inp.rd === "number" ? inp.rd : undefined, 30)),
    monthsSort: sha(ENG.monthsSort([...labels, "Jan-2027", "Nov-2026", "Dec-2026", "Oct-2026"])),
    PLAN: sha(ENG.PLAN),
  };
  return { ver: ENG.VER, days, runs, entry };
}

/**
 * The differences between two locks, one line each ("<run> <key>"), on the keys both keep unless `keys` names them.
 * A run or key that one lock has and the other has not is a difference too, except result keys outside `keys`.
 */
export function diffLocks(before: NumberLock, after: NumberLock, keys?: readonly string[]): string[] {
  const out: string[] = [];
  const keep = (k: string, a: Record<string, string>, b: Record<string, string>) => (keys ? keys.includes(k) : k in a && k in b);
  if (canonical(before.days) !== canonical(after.days)) out.push("days: the recorded days differ");
  for (const [name, h] of Object.entries(before.entry)) if (after.entry[name] !== h) out.push(`entry ${name}`);
  const runs = new Set([...Object.keys(before.runs), ...Object.keys(after.runs)]);
  for (const r of [...runs].sort()) {
    const a = before.runs[r], b = after.runs[r];
    if (!a || !b) { out.push(`${r}: run missing ${a ? "after" : "before"}`); continue; }
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)]))
      if (keep(k, a, b) && a[k] !== b[k]) out.push(`${r} ${k}${!(k in a) || !(k in b) ? " (key missing)" : ""}`);
  }
  return out;
}
