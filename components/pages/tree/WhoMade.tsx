"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { FileImage, Moon, Sun } from "lucide-react";
import { formatFigure as f } from "@/lib/domain/format";
import type { DayWork } from "@/lib/tracking/dayTree";
import { doneWord } from "@/lib/tracking/treeSays";

/** Who made a component on the day (#1400): a lane a station in the order of the work, in it each machine's shift with
 *  its pieces; a press opens the paper it was read from. */
export function WhoMade({ of, open, onOpen }: { of: readonly { stage: string; work: readonly DayWork[] }[]; /** The paper open now. */ open: number | null; onOpen: (w: DayWork) => void }) {
  // the page narrows beside the paper: what was pressed stays in sight
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => { if (open !== null) list.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "center" }); }, [open]);
  return (
    <ol ref={list} className="who" aria-label="Who made it">
      {of.map((s) => { const most = Math.max(1, ...s.work.map((w) => w.pieces)); return (
        <li key={s.stage}>
          <h4>{s.stage}</h4>
          <ul>{s.work.map((w) => { const Shift = w.shift === "Night" ? Moon : Sun; return (
            <li key={`${w.machine}|${w.shift}|${w.recording}`}>
              <button type="button" aria-pressed={open !== null && w.recording === open} disabled={w.recording === null} title={w.recording === null ? "Typed, no paper kept" : `Open the paper: ${f(w.pieces)} ${doneWord(s.stage)}`} onClick={() => onOpen(w)}>
                <span><Shift size={16} aria-hidden /><b>{w.machine || w.shift}</b>{w.machine && <span>{w.shift}</span>}</span>
                <strong>{f(w.pieces)}</strong>
                <i aria-hidden style={{ "--part": `${(w.pieces / most) * 100}%` } as CSSProperties} />
                {w.recording !== null && <small><FileImage size={14} aria-hidden />Its paper</small>}
              </button>
            </li>); })}</ul>
        </li>); })}
    </ol>
  );
}
