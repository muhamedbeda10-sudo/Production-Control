"use client";

import { Button, Loading, Notice } from "hadi-ui";
import { OWED_SHIFTS, type OwedCell, type OwedShown } from "@/lib/domain/assistant/owed";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { useRead } from "./useRead";
import "./owed.css";

// The papers a day still owes (#1419), read by the page itself: right after papers are recorded it says what is left.

const SAID: Record<OwedCell, string> = { in: "In", waiting: "Ready to record", coming: "Coming", missing: "Missing", later: "Later", none: "–" };

export default function Owed({ day, papers }: { day: string; /** Moves when a paper of the chat was pressed. */ papers: string }) {
  const { data, error, again } = useRead<OwedShown>(`owed=${day}`, papers);
  if (!data) return error ? <Notice tone="danger">{error} <Button onClick={again}>Try again</Button></Notice> : <Loading rows={5} />;
  const left = data.rows.reduce((n, r) => n + OWED_SHIFTS.filter((s) => r[s] === "missing").length, 0), quiet = data.machines.filter((m) => !m.coming);
  return (
    <section className="new-owed" aria-label="The papers of the day">
      <header><b>Papers of {formatDayShort(day)}</b><span data-left={left || undefined}>{left ? `${formatFigure(left)} missing` : "None missing"}</span></header>
      <div className="new-scroll"><table>
        <thead><tr><th scope="col">Department</th>{OWED_SHIFTS.map((s) => <th key={s} scope="col">{s}</th>)}</tr></thead>
        <tbody>{data.rows.map((r) => <tr key={r.dept}><th scope="row" dir="auto">{r.dept}</th>{OWED_SHIFTS.map((s) => <td key={s}><span data-is={r[s]}>{SAID[r[s]]}</span></td>)}</tr>)}</tbody>
      </table></div>
      {quiet.length > 0 && <p><b>Machines that usually work and wrote nothing:</b> {quiet.map((m) => `${m.machine} ${m.shift}`).join(", ")}</p>}
    </section>
  );
}
