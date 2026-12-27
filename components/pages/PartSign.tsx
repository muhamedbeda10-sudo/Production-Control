"use client";

import type { CSSProperties, ReactNode } from "react";
import { componentName } from "@/lib/domain/componentName";
import sheet from "@/public/brand/parts.json";

// The factory's own parts as small models (#1343): one for each component, the same in a table's head, a row and a card.
// All are on one picture (public/brand/parts.webp, made by scripts/signs), a cell each. A drawing only stands beside its
// name, so it is said to nobody twice.

export type PartDrawing = keyof typeof sheet.at;

const NAMED: readonly (readonly [RegExp, PartDrawing])[] = [
  [/^core/i, "core"], [/^top cover/i, "cover"], [/^tank/i, "tank"], [/^cable box/i, "cable"], [/^mono/i, "mono"], [/^arrester/i, "arrester"], [/^fin/i, "fins"],
  [/^(case|enclosure)/i, "case"], [/^skid/i, "skid"], [/^box/i, "box"], [/^main door/i, "door"], [/^inner/i, "inner"], [/^bottom/i, "bottom"], [/^hinge/i, "hinge"], [/glass/i, "glass"], [/^insul/i, "sheet"],
];
/** The drawing of a component by the name a plan or a page gives it; null for what has none. */
export function partDrawing(name: string): PartDrawing | null {
  const full = componentName(name.trim());
  return NAMED.find(([re]) => re.test(full))?.[1] ?? null;
}

export function PartSign({ of, size = 26 }: { of: PartDrawing; size?: number }) {
  const [column, row] = sheet.at[of];
  return <span aria-hidden className="part-sign" style={{ "--size": `${size}px`, "--column": column, "--row": row } as CSSProperties} />;
}

/** A row's part: its drawing before its words. A part with no drawing keeps the place, so the names stand in one line. */
export function NamedPart({ part, children }: { part: string; children: ReactNode }) {
  const sign = partDrawing(part);
  return <span className="sign-two">{sign ? <PartSign of={sign} size={26} /> : <span aria-hidden className="no-sign" />}<span className="new-two">{children}</span></span>;
}

/** One line's sign: a transformer, a panel's case, a meter box. */
export const LINE_DRAWN: Record<string, PartDrawing> = { TR: "transformer", LV: "case", MB: "box" };
/** The colour of a line where its rows stand under its name. */
export const LINE_HUE: Record<string, number> = { TR: 3, LV: 1, MB: 2 };
export const LineSign = ({ line, size = 32 }: { line: string; size?: number }) => (LINE_DRAWN[line] ? <PartSign of={LINE_DRAWN[line]} size={size} /> : null);

/** What a section of a report is about: its people, or its line; nothing for another accent. */
export const SectionSign = ({ people, line, size = 32 }: { people: boolean; line: string; size?: number }) => (people ? <PartSign of="people" size={size} /> : <LineSign line={line} size={size} />);

/** What a machine or a station looks like, by its name, its work centre or the stage it stands for; null for what has no drawing. */
export function workDrawing(name: string, centre = "", stage = ""): PartDrawing | null {
  const of = `${stage || centre} ${name}`.toLowerCase();
  if (/shot|blast/.test(of)) return "shot";
  if (/paint/.test(of)) return "painting";
  if (/weld|grind/.test(of)) return "welding";
  if (/fin\b|fins\b/.test(of)) return "fins";
  if (/laser|bodor/i.test(name)) return "laser"; // before its asset code, which reads like a press's
  if (/press|bend|\bb\d-\d/.test(of)) return "press";
  if (/punch|blanking/i.test(`${stage} ${name}`)) return "punch"; // not by the centre: a laser stands in "Laser / punch" too
  return /laser|cut/.test(of) ? "laser" : null;
}
