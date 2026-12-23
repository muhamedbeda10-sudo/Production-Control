"use client";

import { Check, ChevronDown } from "lucide-react";
import { FlowHead, FlowTable } from "@/components/flow/parts";
import { formatFigure } from "@/lib/domain/format";
import type { PageShift } from "@/lib/domain/pageDay";
import { paperKey, type MissingCell, type PaperCell, type PaperGroup } from "@/lib/domain/paperCells";

const cellWords = (c: PaperCell) => (c.word ? c.word : c.got === c.due ? "In" : c.due > 1 ? `${c.got} of ${c.due}` : "Missing");

/** A department shift's rows on the screen's own count, and how many of them still need a look. */
export interface PaperTally { rows: number; look: number }

const sumOf = (groups: readonly PaperGroup[]) => ({ got: groups.reduce((t, g) => t + g.got, 0), due: groups.reduce((t, g) => t + g.due, 0) });

/** The papers of the day in one line (#1270): how many are in, how many are missing; a press opens the grid or folds it. */
export function PapersButton({ groups, missing, shut, auto, onToggle }: { groups: readonly PaperGroup[]; missing: readonly MissingCell[]; shut: boolean; /** as the window's width has it: a wide one shows the grid, and needs no button */ auto: boolean; onToggle: () => void }) {
  const { got, due } = sumOf(groups), left = missing.reduce((t, m) => t + m.left, 0);
  return (
    <button type="button" className="fl-papers-btn" data-auto={auto || undefined} data-shut={shut || undefined} onClick={onToggle}
      title={`The papers each department's shift hands in.${left ? ` Missing: ${missing.map((m) => `${m.dept} ${m.shift}`).join(", ")}` : ""}`}>
      <span><b>{formatFigure(got)}</b> of {formatFigure(due)} papers in</span>{left > 0 && <b className="fl-warn">{formatFigure(left)} missing</b>}<ChevronDown size={14} aria-hidden />
    </button>
  );
}

/** A phone's first thing on Records: the papers still missing, each a press away from its rows. */
export function MissingPapers({ missing, picked, onPick }: { missing: readonly MissingCell[]; picked: string; onPick: (key: string) => void }) {
  return (
    <div className="fl-missing" role="group" aria-label="Papers missing">
      {missing.map((m) => <button key={m.key} type="button" className="chip-toggle" aria-pressed={picked === m.key} onClick={() => onPick(picked === m.key ? "" : m.key)}>{m.dept}, {m.shift} missing</button>)}
    </div>
  );
}

/** The papers of the day (#1257): a department a row, Day and Night, each cell In, Missing, or 1 of 2 where two papers
 *  are expected; a press shows that paper's rows and opens its photo, a second press shows every paper's again. */
export function PapersGrid({ groups, shift, picked, tally, onPick }: { groups: readonly PaperGroup[]; shift: PageShift; picked: string; /** by `paperKey` */ tally: ReadonlyMap<string, PaperTally>; onPick: (key: string) => void }) {
  const { got, due } = sumOf(groups);
  const shifts = (["day", "night"] as const).filter((s) => shift === "full" || shift === s);
  return (
    <section className="fl-section" aria-label="Papers of the day">
      <FlowHead title="Papers of the day" small sub={`${formatFigure(got)} of ${formatFigure(due)} in`} />
      {groups.map((g) => (
        <FlowTable key={g.shop} label={g.title} className="fl-papers">
          <caption>{g.title}, {formatFigure(g.got)} of {formatFigure(g.due)}</caption>
          <thead><tr><th scope="col">Department</th>{shifts.map((s) => <th key={s} scope="col">{s === "day" ? "Day" : "Night"}</th>)}</tr></thead>
          <tbody>
            {g.rows.map((r) => (
              <tr key={r.dept}>
                <th scope="row" title={r.dept}>{r.label}</th>
                {shifts.map((s) => {
                  const c = r[s], key = paperKey(r.dept, s === "day" ? "Day" : "Night"), short = c.got < c.due, t = tally.get(key) ?? { rows: 0, look: 0 };
                  return (
                    <td key={s} data-short={short || undefined}>
                      {c.due + c.rows === 0 ? <span className="fl-muted" title="No paper expected">–</span> : (
                        <button type="button" aria-pressed={picked === key} data-in={!short || undefined} onClick={() => onPick(picked === key ? "" : key)}
                          title={`${r.dept}, ${s}: ${t.rows} row${t.rows === 1 ? "" : "s"}${t.look ? `, ${t.look} need${t.look === 1 ? "s" : ""} a look` : ""}`}>
                          {!short && !c.word && <Check size={14} aria-hidden />}{cellWords(c)}{t.look > 0 && <b className="fl-look-n">{formatFigure(t.look)}<span className="sr-only"> to check</span></b>}
                        </button>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </FlowTable>
      ))}
    </section>
  );
}
