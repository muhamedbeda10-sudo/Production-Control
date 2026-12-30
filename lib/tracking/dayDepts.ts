// What the day added up to by department (#1326): each line's share of its target (R006, the Daily Report's own figure)
// and what held it. A zero is a zero only where something came in: else its paper is missing (R026). No engine figure of
// its own. Pure.
import { componentName } from "@/lib/domain/componentName";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { LINE_NAME, LINE_WORD, type ProductLine } from "@/lib/domain/lines";
import { lvBendingIsCutting } from "@/lib/domain/rules/lvBending";
import { MB_WSTEPS } from "@/lib/domain/rules/routing";
import { orOf, type DeptPart } from "./deptParts";
import { joined } from "./workRules";
import { rowDept } from "./paperGrid";

export interface DeptFact { group: string; dept: string; stage: string; component: string; units: number | null; pieces: number; target: number | null; achieved: number | null }
/** What came in: the day's paper rows, the departments whose paper is still missing, and whether the MTR has rows of it. */
export interface CameIn { papers: readonly { line: ProductLine; stage: string; machine: string }[]; missing: readonly string[]; /** Said to have made nothing: a department, or one line of it. */ none?: readonly { who: string; line?: string }[]; mtr: boolean }
/** A row whose pieces wait for another part: the words the page says it in. */
export interface DayWait { line: ProductLine; stage: string; component: string; mo: string; says: string }

export type CellState = "made" | "nopaper" | "nowork";
export interface DeptShare { /** "cut", "bent"; "" when the line has one figure in the row. */ word: string; /** Its paper rows, as All rows finds them; null = the MTR's. */ rows: { stage: string; q: string } | null; state: CellState; /** Percent of the target. */ share: number | null; /** Its components, the furthest under the target first. */ parts: DeptPart[] }
export interface DeptDayRow { key: string; label: string; cells: Record<ProductLine, DeptShare[]>; held: string }

const GROUP: Record<string, ProductLine> = { TX: "TR", LV: "LV", MB: "MB" };
const ROWS: readonly { key: string; label: string; depts: readonly [dept: string, word: string][] }[] = [
  { key: "cut", label: "Cutting and bending", depts: [["Cutting / Bending", ""], ["Cutting", "cut"], ["Pressing", "pressed"], ["Bending", "bent"]] },
  { key: "weld", label: "Welding", depts: [["Welding", ""]] },
  { key: "blast", label: "Shot blasting", depts: [["Shot Blasting", ""]] },
  { key: "paint", label: "Painting", depts: [["Painting", ""]] },
  { key: "deliver", label: "Delivery", depts: [["Delivery", ""]] },
];

/** A row's departments on a line, as its cells name them: what the card over one of them is made of (#1355). */
export const deptsOfRow = (key: string, line: ProductLine, facts: readonly DeptFact[]): string[] =>
  (ROWS.find((r) => r.key === key)?.depts ?? []).map(([dept]) => dept).filter((dept) => facts.some((f) => GROUP[f.group] === line && f.dept === dept));
export const rowLabel = (key: string): string => ROWS.find((r) => r.key === key)?.label ?? "";
export const lineOfGroup = (group: string): ProductLine | undefined => GROUP[group];

const STEP: Record<string, string> = { cut: "cutting", pressed: "pressing", bent: "bending" };

/** The paper stages behind a department's figure: an LV panel's bending is read off its cutting on the days before 29-12 (R040), a meter
 *  box's welding has steps of its own, and its pressing is written as Pressing or as Bending on the press. */
export function deptStages(line: ProductLine, dept: string, day: string): string[] {
  if (dept === "Cutting / Bending" || (dept === "Bending" && line === "LV" && lvBendingIsCutting(day))) return ["Cutting", "Bending"];
  if (dept === "Pressing") return ["Pressing", "Bending"];
  return dept === "Welding" && line === "MB" ? ["Welding", ...MB_WSTEPS] : [dept];
}
export function stateOf(line: ProductLine, dept: string, came: CameIn, day: string): CellState {
  if (dept === "Delivery") return came.mtr ? "made" : "nopaper";
  const stages = deptStages(line, dept, day).map((s) => s.toLowerCase()), press = /press/i;
  if (came.papers.some((p) => p.line === line && stages.includes(p.stage.toLowerCase()) && (dept !== "Pressing" || press.test(p.stage) || press.test(p.machine)) && (dept !== "Bending" || line !== "MB" || !press.test(p.machine)))) return "made";
  const owed = new Set(deptStages(line, dept, day).map((stage) => rowDept({ stage, machine: dept === "Pressing" ? "MB Press" : "", part: "", line })));
  // a department whose paper of this line was said to be nothing owes none; another behind the same figure still may
  for (const n of came.none ?? []) if (n.line === line) owed.delete(n.who.trim());
  return came.missing.some((z) => owed.has(z.trim())) ? "nopaper" : "nowork";
}

const low = (s: string) => s.charAt(0).toLowerCase() + s.slice(1), part = (key: string) => componentName(key).toLowerCase();
/** What kept a department under its target: the components with pieces and no whole unit, with what they wait for; then
 *  those with nothing made, then the ones furthest under. */
function heldOf(line: ProductLine, dept: string, facts: readonly DeptFact[], waits: readonly DayWait[], day: string): string {
  const short = facts.filter((f) => f.achieved !== null && f.achieved < 1), stages = deptStages(line, dept, day).map((s) => s.toLowerCase());
  const waiting = [...new Map(waits.filter((w) => w.line === line && stages.includes(w.stage.toLowerCase())).map((w) => [`${w.component}|${w.mo}`, w])).values()];
  const none = short.filter((f) => !f.units && f.pieces > 0).flatMap((f) => {
    const mine = waiting.filter((w) => w.component === f.component).slice(0, 2);
    return mine.length ? [`${f.units === 0 ? "no whole" : "the"} ${part(f.component)}: ${joined(mine.map((w) => `order ${w.mo.replace(/^.*\/MO\//, "")} ${low(w.says)}`))}`] : [];
  });
  if (facts.some((f) => f.units === 0) && facts.every((f) => !f.units) && !none.length) return "no whole unit of any component";
  const told = none.slice(0, 2), zero = short.filter((f) => f.units === 0 && !told.some((t) => t.startsWith(`no whole ${part(f.component)}:`))).map((f) => part(f.component));
  if (zero.length) told.push(`no whole ${orOf(zero)}`);
  if (none.length) return told.join("; ");
  const least = short.filter((f) => (f.units ?? 0) > 0 && f.target !== null && f.units! < f.target).sort((a, b) => a.units! - b.units!).slice(0, 3);
  return [...told, least.map((f, i) => `${part(f.component)} ${formatFigure(f.units!)}${i ? "" : ` whole units of ${formatFigure(f.target!)}`}`).join(", ")].filter(Boolean).join("; ");
}

const under = (p: DeptPart) => (p.target ? (p.units ?? 0) / p.target : Infinity);
/** A component the department does not make (the fins at cutting, all but the box at the press) is no bar of it. */
const partsOf = (facts: readonly DeptFact[]): DeptPart[] => facts.filter((f) => f.units !== null || f.pieces > 0).map((f) => ({ name: componentName(f.component), units: f.units, pieces: f.pieces, target: f.target })).sort((a, b) => under(a) - under(b));

export function dayDepts(x: { /** The day read, YYYY-MM-DD. */ day: string; facts: readonly DeptFact[]; lines: readonly ProductLine[]; came: CameIn; waits: readonly DayWait[]; mtrTo: string | null; /** A day the factory works: an off day waits for no MTR. */ works: boolean }): DeptDayRow[] {
  return ROWS.map((row): DeptDayRow => {
    const cells = {} as DeptDayRow["cells"], says: string[] = [], silent: ProductLine[] = [], partly: string[] = [];
    for (const line of x.lines) {
      cells[line] = row.depts.flatMap(([dept, word]): DeptShare[] => {
        const facts = x.facts.filter((f) => GROUP[f.group] === line && f.dept === dept);
        if (!facts.length) return [];
        const came = stateOf(line, dept, x.came, x.day), state = dept === "Delivery" && came === "nopaper" && !x.works ? "nowork" : came, achieved = facts.find((f) => f.achieved !== null)?.achieved ?? null;
        if (state === "made") { const held = heldOf(line, dept, facts, x.waits, x.day); if (held) says.push(`${LINE_NAME[line]}${word ? ` (${word})` : ""}: ${held}`); }
        return [{ word, rows: dept === "Delivery" ? null : { stage: deptStages(line, dept, x.day).join(","), q: dept === "Pressing" ? "press" : "" }, state, share: state !== "made" || achieved === null ? null : Math.round(achieved * 100), parts: partsOf(facts) }];
      });
      // a line with a paper of one of its steps is told which of them has none
      const none = row.key === "deliver" ? [] : cells[line].filter((c) => c.state === "nopaper");
      if (none.length && cells[line].some((c) => c.state === "made")) partly.push(`No ${orOf(none.map((c) => STEP[c.word] ?? row.label.toLowerCase()))} paper of the ${LINE_WORD[line]}`);
      else if (none.length) silent.push(line);
    }
    if (silent.length) says.push(`No ${row.label.toLowerCase()} paper of the ${joined(silent.map((l) => LINE_WORD[l]))}`);
    says.push(...partly);
    if (row.key === "deliver" && x.works && !x.came.mtr) says.push(x.mtrTo ? `The last MTR row is of ${formatDayShort(x.mtrTo)}` : "The MTR has no row yet");
    return { key: row.key, label: row.label, cells, held: says.join(". ") };
  }).filter((r) => x.lines.some((l) => r.cells[l].length > 0));
}
