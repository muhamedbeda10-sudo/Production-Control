// The panel projects counted by their cutting programs (ADR 0150), as the pages, the card, the reports and the assistant
// read them off a run: how many times each program ran, the whole units that makes, what the next unit lacks, and what a
// cutting paper said in whole units beside them. The rule is lib/domain/rules/cuttingPrograms.ts; nothing is counted here. Pure.
import { isoOf } from "@/lib/domain/dates";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import type { CutPrograms, OrderParts } from "./engine";

const eq = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export interface CutProgram { no: number; name: string; thickness: number | null; minutes: number | null; machine: string; runs: number; /** The next unit still waits for it. */ lacking: boolean }
export interface CutProject {
  fg: string; line: string; /** The first day it counts by its programs. */ from: string;
  units: number;
  /** The runs each program needs for all the project's orders ask of it since then; null when no order is on the plan. */
  needed: number | null;
  mos: string[]; programs: CutProgram[]; /** The words its papers name programs by. */ written: string[];
  /** The whole units its cutting papers wrote since then, to compare; null when none did. */
  said: number | null;
  days: { day: string; units: number; said: number | null }[];
}

export function cutProjectsOf(run: readonly CutPrograms[], parts: readonly OrderParts[]): CutProject[] {
  return run.map((p) => {
    // every component of a unit is cut with it: one of them says what the orders ask and have
    const asked = parts.filter((b) => p.mos.some((m) => eq(m, b.mo))).flatMap((b) => b.components[0]?.stages.filter((s) => s.stage === "Cutting") ?? []);
    const plan = asked.reduce((n, s) => n + s.plan, 0), done = asked.reduce((n, s) => n + s.done, 0), said = p.days.flatMap((d) => (d.said === null ? [] : [d.said]));
    return {
      fg: p.fg, line: p.line, from: p.from, units: p.units, mos: p.mos, programs: p.programs, written: p.written, needed: asked.length ? Math.max(0, plan - done) + p.units - p.over : null,
      said: said.length ? said.reduce((a, b) => a + b, 0) : null, days: p.days.map((d) => ({ ...d, day: isoOf(d.day) })),
    };
  });
}

/** The projects of these orders. */
export const projectsOfMos = (all: readonly CutProject[], mos: readonly string[]): CutProject[] => all.filter((p) => p.mos.some((m) => mos.some((x) => eq(x, m))));

const names = (xs: readonly string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
export const unitWords = (n: number) => `${formatFigure(n)} ${n === 1 ? "unit" : "units"}`;
export const lackingOf = (p: Pick<CutProject, "programs">) => p.programs.filter((x) => x.lacking);

/** Where a project stands, in one sentence: "3 units cut. The next one waits for RIGHT DOOR-004". */
export function programsSay(p: CutProject): string {
  const all = p.programs.every((x) => x.runs === 0), lacks = lackingOf(p);
  if (all) return "No program of it ran yet";
  return `${p.units ? `${unitWords(p.units)} cut` : "No whole unit cut yet"}. ${lacks.length === p.programs.length ? "The next one waits for every program" : `The next one waits for ${names(lacks.map((x) => x.name))}`}`;
}
/** What a program's bar says beside it. */
export const programNote = (x: CutProgram): string => [x.lacking && "the next unit waits for it", x.machine, x.thickness !== null && `${formatFigure(x.thickness)} mm`, x.minutes !== null && `${formatFigure(x.minutes)} min a run`].filter(Boolean).join(", ");

/** The papers' whole units beside the programs', where they differ; null when they agree or none was written. */
export const programsDiffer = (p: CutProject): string | null =>
  p.said === null || p.said === p.units ? null : `Since ${formatDayShort(p.from)} the cutting messages say ${unitWords(p.said)}, the programs make ${p.units ? unitWords(p.units) : "none"}: the programs count`;

/** What a paper does to the projects it touches, for the card shown before it is saved. */
export function programsMoved(before: readonly CutProject[], after: readonly CutProject[]): { fg: string; before: string; after: string }[] {
  const gone = before.filter((p) => !after.some((x) => eq(x.fg, p.fg))).map((p) => ({ fg: p.fg, before: unitWords(p.units), after: "Not counted by its programs any more: its cutting papers count as any other panel's" }));
  return [...gone, ...after.flatMap((p) => {
    const was = before.find((x) => eq(x.fg, p.fg)), same = was && was.said === p.said && was.programs.every((x, i) => x.runs === p.programs[i]?.runs);
    return same ? [] : [{ fg: p.fg, before: was ? unitWords(was.units) : unitWords(0), after: [programsSay(p), programsDiffer(p)].filter(Boolean).join(". ") }];
  })];
}
