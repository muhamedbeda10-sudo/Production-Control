"use client";

import { Against, Notice, Section } from "hadi-ui";
import { formatDayShort } from "@/lib/domain/format";
import { programNote, programsDiffer, programsSay, type CutProject } from "@/lib/tracking/cutPrograms";

const WORDS = { actual: "Runs", plan: "Needed" };

/** A panel project counted by its cutting programs (ADR 0150): a bar a program, how many times it ran of the runs its
 *  orders need; the units are those of the program run least, and those the next unit waits for say so. */
export function CutPrograms({ of }: { of: CutProject[] }) {
  return of.map((p) => { const differ = programsDiffer(p); return (
    <Section key={p.fg} title="Cutting programs" note={`Each program run once cuts one unit. Counted since ${formatDayShort(p.from)}${p.mos.length > 1 ? `, for the ${p.mos.length} orders of the project` : ""}`}>
      <Against title={programsSay(p)} words={WORDS} items={p.programs.map((x) => ({ label: x.name, actual: x.runs, plan: p.needed || null, unit: "runs", note: programNote(x) || undefined }))} />
      {differ && <Notice tone="warning">{differ}.</Notice>}
    </Section>
  ); });
}
