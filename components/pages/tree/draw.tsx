"use client";

import type { CSSProperties, ReactNode } from "react";
import { formatFigure as f } from "@/lib/domain/format";
import type { NeedStage } from "@/lib/tracking/orderNeeds";
import { Pic } from "@/components/pages/panel/draw";
import "./tree.css";

// The pieces a tree is drawn of (#1398): its root, its branches and their leaves, tied by lines. Figures and words are
// handed in; colour repeats what a word beside it says.

export type Tone = "ok" | "bad" | "mid" | "rest";
export const STAGE_WORD: Record<NeedStage, string> = { Cut: "Cut", Press: "Pressed", Bend: "Bent", Weld: "Welded", Blast: "Blasted", Paint: "Painted", Delivered: "On the MTR" };
const share = (n: number, of: number) => ({ "--part": `${of > 0 ? Math.min(1, n / of) * 100 : 0}%` }) as CSSProperties;

export const Tree = ({ label, children }: { label: string; children: ReactNode }) => <div className="tree" role="group" aria-label={label}>{children}</div>;

export function Root({ name, sub, value, of, words, tone = "ok", children }: { name: ReactNode; sub?: ReactNode; value?: number; of?: number; words?: ReactNode; tone?: Tone; children?: ReactNode }) {
  const round = 2 * Math.PI * 30;
  return (
    <div className="tree-root" data-tone={tone}>
      {!!of && <span className="tree-ring" aria-hidden><svg viewBox="0 0 72 72"><circle cx="36" cy="36" r="30" />{!!value && <circle cx="36" cy="36" r="30" data-part="" strokeDasharray={`${round * Math.min(1, value / of)} ${round}`} transform="rotate(-90 36 36)" />}</svg><b>{Math.floor((Math.min(value ?? 0, of) / of) * 100)}%</b></span>}
      <div><strong>{name}</strong>{sub && <span className="tree-quiet">{sub}</span>}{words && <p>{words}</p>}</div>
      {children}
    </div>
  );
}

export interface Step { name: string; n: number; of: number; here?: boolean }
/** One branch: a component. Pressed, its leaves show. */
export function Branch({ name, end, words, steps, face, mark, tone, open, onOpen, children }: { name: string; end?: ReactNode; words?: ReactNode; steps: readonly Step[]; /** In the place of the steps: what a day made. */ face?: ReactNode; mark?: ReactNode; tone: Tone; open: boolean; onOpen: () => void; /** Its leaves, while it is open. */ children?: ReactNode }) {
  return (
    <li className="tree-branch" data-tone={tone} data-open={open || undefined}>
      <div className="tree-stem"><button type="button" aria-expanded={open} onClick={onOpen}>
        <span className="tree-head"><Pic name={name} size={38} /><b>{name}</b>{end && <span>{end}</span>}</span>
        {steps.length > 0 && <span className="tree-steps">{steps.map((s) => <span key={s.name} data-here={s.here || undefined} data-full={s.n >= s.of || undefined}><small>{s.name}</small><i style={share(s.n, s.of)} /><b>{f(s.n)}</b></span>)}</span>}
        {face}
        {words && <span className="tree-words">{words}</span>}
        {mark && <span className="tree-mark">{mark}</span>}
      </button></div>
      {open && children}
    </li>
  );
}
export const Branches = ({ count, children }: { count: number; children: ReactNode }) => <ul className="tree-branches" style={{ "--n": count } as CSSProperties}>{children}</ul>;

/** The leaves of the open branch, in the frame that hangs from it. */
export function Leaves({ title, note, end, children }: { title: ReactNode; note?: ReactNode; end?: ReactNode; children: ReactNode }) {
  return <section className="tree-under"><header><h3>{title}</h3>{note && <span className="tree-quiet">{note}</span>}{end && <span className="tree-end">{end}</span>}</header>{children}</section>;
}
export function Leaf({ no, name, title, per, n, of, says, tone, loud, open, onOpen }: { no: number | null; name: string; title?: string; per?: ReactNode; n?: number | null; of?: number; says?: ReactNode; tone: Tone; /** Drawn as something to answer. */ loud?: boolean; open?: boolean; onOpen?: () => void }) {
  const inside = <><span className="tree-no">{no ?? "–"}</span><span className="tree-name">{name}</span>{per && <span className="tree-per">{per}</span>}{typeof n === "number" && !!of && <i style={share(n, of)} />}{says && <span className="tree-says">{says}</span>}</>;
  return <li className="tree-leaf" data-tone={tone} data-loud={loud || undefined} data-open={open || undefined} title={title}>{onOpen ? <button type="button" aria-expanded={!!open} onClick={onOpen}>{inside}</button> : <span>{inside}</span>}</li>;
}
export const LeafList = ({ children }: { children: ReactNode }) => <ul className="tree-leaves">{children}</ul>;
