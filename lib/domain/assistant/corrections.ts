// What a person puts right on a paper's rows before recording them (#1427): kept, so that the same writing is looked at
// twice on the next paper. Codes alone: a figure, an order or a note is of one paper. Pure: lib/server/assistant/kept.ts
// stores it, and the codes themselves stay in Setup › Forms.

import { cellText, EDITS, type RowEdit, type RowKind } from "./records";
import { keptOf, sameName, type KeptIn } from "./kept";

type Row = Record<string, unknown>;
/** A cell of a row, as it was read and as it was put right. */
export interface Fixed { kind: RowKind; at: number; key: string; from: string; to: string }

/** The cells that are codes, each with the cells of its row that say where it stood. */
const CODES: Readonly<Record<RowKind, Readonly<Record<string, readonly string[]>>>> = {
  production: { part: ["stage"], parts_no: ["part", "stage"], stage: ["part"], machine: ["stage"] },
  attendance: { dept: [] },
  extra: { stage: ["machine"], machine: ["stage"] },
};

/** The corrections of a paper after one more edit; a row taken out moves those under it up. */
export function fixedAfter(was: readonly Fixed[], before: Row, e: RowEdit, after: Row): Fixed[] {
  if (e.back) return [...was];
  if (!e.cells) return was.flatMap((f) => (f.kind !== e.kind || f.at < e.at ? [f] : f.at === e.at ? [] : [{ ...f, at: f.at - 1 }]));
  const cell = (input: Row, key: string) => cellText((input[e.kind] as Row[])[e.at][key]);
  return Object.keys(CODES[e.kind]).reduce<Fixed[]>((all, key) => {
    const from = cell(before, key), to = cell(after, key);
    if (from === to) return all;
    const mine = (f: Fixed) => f.kind === e.kind && f.at === e.at && f.key === key, first = all.find(mine)?.from ?? from;
    return [...all.filter((f) => !mine(f)), ...(first && to && !sameName(first, to) ? [{ kind: e.kind, at: e.at, key, from: first, to }] : [])];
  }, [...was]);
}

/** One correction as it is kept: where it was read as what, and what it is. `back`: the one it proves wrong. */
export interface Learned { kept: KeptIn; back: KeptIn }

/** What the corrections of a recorded paper teach. The same reading put right in two ways teaches nothing. */
export function learnedOf(fixed: readonly Fixed[], input: Row): Learned[] {
  const all = fixed.flatMap((f): Learned[] => {
    const row = (input[f.kind] as Row[] | undefined)?.[f.at], label = EDITS[f.kind].find((c) => c.key === f.key)?.label;
    if (!row || !label) return [];
    const where = CODES[f.kind][f.key].map((k) => cellText(row[k])).filter(Boolean);
    const one = (from: string, to: string) => keptOf({ kind: "paper", name: [`${label} ${from}`, ...where].join(", "), words: to });
    const kept = one(f.from, f.to), back = one(f.to, f.from);
    return typeof kept === "string" || typeof back === "string" ? [] : [{ kept, back }];
  });
  return all.filter((l, i) => all.findIndex((x) => sameName(x.kept.name, l.kept.name)) === i && all.every((x) => !sameName(x.kept.name, l.kept.name) || sameName(x.kept.words, l.kept.words)));
}

/** What was learned, for the model when a paper is sent. */
export function papersKept(all: readonly KeptIn[], hide: (s: string) => string): string {
  const of = all.filter((k) => k.kind === "paper");
  return of.length ? `Read wrong before on papers of this person, and what it was. When you read the same again in the same place, look at the photo once more; write what the paper says, never swap one for the other blindly, and paper_guide comes first.\n${of.map((k) => `- ${hide(k.name)}: it was ${hide(k.words)}`).join("\n")}` : "";
}
