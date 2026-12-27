"use client";

import { Sign, SignBox, type SignStuff } from "hadi-ui";
import { componentName } from "@/lib/domain/componentName";

// The factory's own parts as Hadi draws its signs (#1343): one small drawing for each component, the same in a table's
// head, a row and a card. Drawn from what each part is (a core's legs and yokes, a cover with its bushings).

type Box = readonly [SignStuff, x: number, y: number, z: number, X: number, Y: number, Z: number];
const LEGS = [-7, -1, 5], RIBS = [-9, -5, -1, 3, 7];
const DRAWN = {
  core: [["steel", -10, -2, 0, 10, 2, 3], ["warm", -9, -3, 3, -4, 3, 12], ["warm", -2.5, -3, 3, 2.5, 3, 12], ["warm", 4, -3, 3, 9, 3, 12], ["steel", -10, -2, 12, 10, 2, 15]],
  cover: [["main", -10, -8, 3, 10, 8, 6], ...LEGS.map((x): Box => ["warm", x, -2, 6, x + 3, 1, 13])],
  tank: [["main", -9, -7, 0, 9, 7, 14], ["steel", -9, -7, 14, 9, 7, 15.5]],
  cable: [["main", -5, -5, 2, 5, 5, 15], ["steel", -3, 5, 5, 3, 5.6, 12]],
  mono: [["main", -3, -4, 0, 3, 4, 17]],
  arrester: [["steel", -9, -3, 2, 9, 3, 4], ["warm", -7, -1.5, 4, -4, 1.5, 13], ["warm", -1.5, -1.5, 4, 1.5, 1.5, 13], ["warm", 4, -1.5, 4, 7, 1.5, 13]],
  fins: RIBS.map((x): Box => ["main", x, -7, 0, x + 1.6, 7, 14]),
  case: [["main", -6, -5, 0, 6, 5, 19], ["steel", -4, 5, 4, 4, 5.5, 16]],
  skid: [["steel", -11, -7, 3, 11, -4, 6], ["steel", -11, -4, 3, -8, 4, 6], ["steel", 8, -4, 3, 11, 4, 6], ["steel", -11, 4, 3, 11, 7, 6]],
  box: [["main", -8, -4, 0, 8, 4, 16], ["steel", -6, 4, 8, 6, 4.6, 14]],
  door: [["main", -8, -1, 0, 8, 1, 17], ["steel", 4, 1, 7, 6, 2, 10]],
  inner: [["steel", -8, -1, 2, 8, 1, 14]],
  bottom: [["main", -9, -6, 4, 9, 6, 6.5]],
  hinge: [["steel", -9, -1, 6, 9, 2, 9]],
  glass: [["steel", -6, -1, 4, 6, 0, 13]],
  sheet: [["steel", -7, -5, 5, 7, 5, 6.5]],
  laser: [["steel", -11, -8, 0, 11, 8, 4], ["warm", -9, -6, 4, 9, 6, 5], ["main", -2, -9, 5, 2, 9, 11]],
} as const satisfies Record<string, readonly Box[]>;
export type PartDrawing = keyof typeof DRAWN;

const NAMED: readonly (readonly [RegExp, PartDrawing])[] = [
  [/^core/i, "core"], [/^top cover/i, "cover"], [/^tank/i, "tank"], [/^cable box/i, "cable"], [/^mono/i, "mono"], [/^arrester/i, "arrester"], [/^fin/i, "fins"],
  [/^(case|enclosure)/i, "case"], [/^skid/i, "skid"], [/^box/i, "box"], [/^main door/i, "door"], [/^inner/i, "inner"], [/^bottom/i, "bottom"], [/^hinge/i, "hinge"], [/glass/i, "glass"], [/^insul/i, "sheet"],
];
/** The drawing of a component by the name a plan or a page gives it; null for what has none. */
export function partDrawing(name: string): PartDrawing | null {
  const full = componentName(name.trim());
  return NAMED.find(([re]) => re.test(full))?.[1] ?? null;
}

/** One line's sign: a transformer, a panel's case, a meter box. */
export function LineSign({ line, size = 28 }: { line: string; size?: number }) {
  return line === "TR" ? <Sign name="transformer" size={size} /> : <PartSign of={line === "LV" ? "case" : "box"} size={size} />;
}

/** What a section of a report is about: its people, or its line; nothing for another accent. */
export function SectionSign({ people, line, size = 30 }: { people: boolean; line: string; size?: number }) {
  return people ? <Sign name="people" size={size} /> : ["TR", "LV", "MB"].includes(line) ? <LineSign line={line} size={size} /> : null;
}

export function PartSign({ of, size = 24 }: { of: PartDrawing; size?: number }) {
  return <Sign size={size} down={5}>{DRAWN[of].map(([stuff, x, y, z, X, Y, Z], i) => <SignBox key={i} of={stuff} from={[x, y, z]} to={[X, Y, Z]} />)}</Sign>;
}
