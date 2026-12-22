"use client";

import { Check } from "lucide-react";
import { FlowHead, FlowTable } from "@/components/flow/parts";
import { formatFigure } from "@/lib/domain/format";
import type { PageShift } from "@/lib/domain/pageDay";
import { paperKey, type PaperCell, type PaperGroup } from "@/lib/domain/paperCells";

const cellWords = (c: PaperCell) => (c.word ? c.word : c.got === c.due ? "In" : c.due > 1 ? `${c.got} of ${c.due}` : "Missing");

/** The papers of the day (#1257): a department a row, Day and Night, each cell In, Missing, or 1 of 2 where two papers
 *  are expected; a press shows that paper's rows and opens its photo, a second press shows every paper's again. */
export function PapersGrid({ groups, shift, picked, onPick }: { groups: readonly PaperGroup[]; shift: PageShift; picked: string; onPick: (key: string) => void }) {
  const got = groups.reduce((t, g) => t + g.got, 0), due = groups.reduce((t, g) => t + g.due, 0);
  const shifts = (["day", "night"] as const).filter((s) => shift === "full" || shift === s);
  return (
    <section className="fl-section" aria-label="Papers of the day">
      <FlowHead title="Papers of the day" small sub={`${formatFigure(got)} of ${formatFigure(due)}`} />
      {groups.map((g) => (
        <FlowTable key={g.shop} label={g.title} className="fl-papers">
          <caption>{g.title}, {formatFigure(g.got)} of {formatFigure(g.due)}</caption>
          <thead><tr><th scope="col">Department</th>{shifts.map((s) => <th key={s} scope="col">{s === "day" ? "Day" : "Night"}</th>)}</tr></thead>
          <tbody>
            {g.rows.map((r) => (
              <tr key={r.dept}>
                <th scope="row" title={r.dept}>{r.label}</th>
                {shifts.map((s) => {
                  const c = r[s], key = paperKey(r.dept, s === "day" ? "Day" : "Night"), short = c.got < c.due;
                  return (
                    <td key={s} data-short={short || undefined}>
                      {c.due + c.rows === 0 ? <span className="fl-muted" title="No paper expected">–</span> : (
                        <button type="button" aria-pressed={picked === key} data-in={!short || undefined} onClick={() => onPick(picked === key ? "" : key)}
                          title={`${r.dept}, ${s}: ${c.rows} row${c.rows === 1 ? "" : "s"}`}>
                          {!short && !c.word && <Check size={14} aria-hidden />}{cellWords(c)}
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
