// The cutting programs of a panel's project (ADR 0150, #1432, Beda 28-12): a nesting cuts one unit with a fixed list of
// programs, each run once. So the units cut are the runs of the program run least, and the programs with no run beyond
// them are what the next unit lacks. Which programs a project has, from which day it counts by them, their minutes and
// machine stand in Setup › Factory settings › Cutting programs (`CutProgram`). Pure.

/** A program of a project's list. */
export interface ProgramRow {
  /** The project's FG, as its orders write it. */
  fg: string;
  /** Its number on the project's sheet. */
  no: number;
  name: string;
  /** Other names papers write for it, comma separated; a name two programs share is spread evenly over them. */
  also: string;
  /** Sheet thickness, mm, and the minutes of one run; null = not given. */
  thickness: number | null;
  minutes: number | null;
  machine: string;
  /** The first day (YYYY-MM-DD) the project counts by its programs; the earliest of its rows. None on any of them (a list
   *  still being typed): it does not count by them yet. */
  fromDay: string;
}

/** The check of a whole-unit cutting row of a project that counts by its programs: kept, compared, counted nowhere. */
export const COMPARED = "compared only: its project counts by its cutting programs";

/** Runs written on a paper: the programs they may be (one, or those sharing the name written) and how many. */
export interface ProgramRuns { of: readonly number[]; runs: number }

export interface ProgramsState {
  /** Whole units cut: every program run at least so many times. */
  units: number;
  /** Runs of each program, in the list's order. */
  runs: number[];
  /** The programs (places in the list) the next unit still lacks. */
  lacking: number[];
}

export interface Project {
  fg: string;
  from: string;
  programs: readonly ProgramRow[];
  /** The programs a paper's words name (places in the list); empty = none of this project's. */
  named(words: unknown): number[];
}

const key = (x: unknown) => String(x ?? "").toLowerCase().replace(/[^\p{L}\p{N}.]+/gu, " ").trim();
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The projects that count by programs, by their FG. A project none of whose rows has a day does not count by them. */
export function projectsOf(rows: readonly ProgramRow[]): Map<string, Project> {
  const by = new Map<string, ProgramRow[]>();
  for (const r of rows) {
    const k = key(r.fg);
    if (k) by.set(k, [...(by.get(k) ?? []), r]);
  }
  const out = new Map<string, Project>();
  for (const [k, list] of by) {
    const from = list.map((r) => r.fromDay).filter((d) => DAY.test(d)).sort()[0];
    if (!from) continue;
    const programs = [...list].sort((a, b) => a.no - b.no), words = new Map<string, number[]>();
    const add = (w: string, i: number) => { const x = key(w), had = words.get(x) ?? []; if (x && !had.includes(i)) words.set(x, [...had, i]); };
    // a program's own name names it alone, whatever another one is also called
    programs.forEach((p, i) => { for (const w of p.also.split(",")) add(w, i); });
    programs.forEach((p, i) => { words.set(key(p.name), [i]); });
    programs.forEach((p, i) => { for (const w of [`${p.no}`, `program ${p.no}`]) if (!words.has(w)) words.set(w, [i]); });
    out.set(k, { fg: list[0].fg, from, programs, named: (w) => words.get(key(w)) ?? [] });
  }
  return out;
}
export const projectOf = (projects: ReadonlyMap<string, Project>, fg: unknown): Project | undefined => (projects.size ? projects.get(key(fg)) : undefined);

/** One word for a program however a paper names it (its number, its name, another name), to compare two papers' rows;
 *  null = the row is no program's. */
export function programWord(projects: ReadonlyMap<string, Project>, stage: unknown, fg: unknown, part: unknown): string | null {
  const p = key(stage) === "cutting" ? projectOf(projects, fg) : undefined, of = p?.named(part) ?? [];
  return of.length ? `program ${of.map((i) => p!.programs[i].no).join(", ")}` : null;
}

/** Runs shared by several programs, given to the ones run least first: they end as even as they can. */
function spread(runs: number[], of: readonly number[], q: number): void {
  const at = [...of].sort((a, b) => runs[a] - runs[b] || a - b);
  let left = q;
  for (let n = 1; n <= at.length && left > 0; n++) {
    // lift the first n, level with each other, up to the next one (the last step: as far as the runs go)
    const level = runs[at[0]], room = n < at.length ? (runs[at[n]] - level) * n : Infinity, give = Math.min(left, room), each = Math.floor(give / n), over = give - each * n;
    for (let i = 0; i < n; i++) runs[at[i]] += each + (i < over ? 1 : 0);
    left -= give;
  }
}

/** One name twice in a project's list: a paper's word would name only one of them, so the other never runs. */
export const twiceNamed = (rows: readonly ProgramRow[], fg: string): string | null => {
  const names = rows.filter((r) => key(r.fg) === key(fg)).map((r) => r.name);
  return names.find((n, i) => names.findIndex((x) => key(x) === key(n)) !== i) ?? null;
};
/** The FG as the plan writes it, when what was typed differs from it by its separators alone. */
export const planFgOf = (fg: string, onPlan: readonly string[]): string | null => (onPlan.includes(fg.trim()) ? null : onPlan.find((x) => key(x) === key(fg)) ?? null);

/** Where a project stands after these runs. */
export function programsState(count: number, papers: readonly ProgramRuns[]): ProgramsState {
  const runs = Array.from({ length: count }, () => 0), shared = new Map<string, ProgramRuns>();
  for (const p of papers) {
    if (p.of.length === 1) runs[p.of[0]] += p.runs;
    else if (p.of.length) { const k = p.of.join(","), had = shared.get(k); shared.set(k, { of: p.of, runs: (had?.runs ?? 0) + p.runs }); }
  }
  for (const s of shared.values()) spread(runs, s.of, s.runs);
  const units = count ? Math.min(...runs) : 0;
  return { units, runs, lacking: runs.flatMap((r, i) => (r <= units ? [i] : [])) };
}
