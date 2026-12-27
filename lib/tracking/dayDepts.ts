// What the day added up to by department (#1326): each line's share of its target (R006, the Daily Report's own figure)
// and what held it. A zero is a zero only where something came in: else its paper is missing (R026). No engine figure of
// its own. Pure.
import { componentName } from "@/lib/domain/componentName";
import { formatDayShort, formatFigure } from "@/lib/domain/format";
import { LINE_NAME, LINE_WORD, type ProductLine } from "@/lib/domain/lines";
import { MB_WSTEPS } from "@/lib/domain/rules/routing";
import { joined } from "./workRules";
import { rowDept } from "./paperGrid";

export interface DeptFact { group: string; dept: string; stage: string; component: string; units: number | null; pieces: number; target: number | null; achieved: number | null }
/** What came in: the day's paper rows, the departments said to have made nothing, and whether the MTR has rows of it. */
export interface CameIn { papers: readonly { line: ProductLine; stage: string; machine: string }[]; none: readonly string[]; mtr: boolean }
/** A row whose pieces wait for another part: the words the page says it in. */
export interface DayWait { line: ProductLine; stage: string; component: string; mo: string; says: string }

export type CellState = "made" | "nopaper" | "nowork";
export interface DeptShare { /** "cut", "bent"; "" when the line has one figure in the row. */ word: string; stage: string; state: CellState; /** Percent of the target. */ share: number | null }
export interface DeptDayRow { key: string; label: string; cells: Record<ProductLine, DeptShare[]>; held: string }

const GROUP: Record<string, ProductLine> = { TX: "TR", LV: "LV", MB: "MB" };
const ROWS: readonly { key: string; label: string; depts: readonly [dept: string, word: string, stage: string][] }[] = [
  { key: "cut", label: "Cutting and bending", depts: [["Cutting / Bending", "", "Cutting"], ["Cutting", "cut", "Cutting"], ["Pressing", "pressed", "Bending"], ["Bending", "bent", "Bending"]] },
  { key: "weld", label: "Welding", depts: [["Welding", "", "Welding"]] },
  { key: "blast", label: "Shot blasting", depts: [["Shot Blasting", "", "Shot Blasting"]] },
  { key: "paint", label: "Painting", depts: [["Painting", "", "Painting"]] },
  { key: "deliver", label: "Delivery", depts: [["Delivery", "", "Delivery"]] },
];

/** The paper stages behind a department's figure: an LV panel's bending may be read off its cutting (ADR 0104), a meter
 *  box's welding has steps of its own, and its pressing is written as Pressing or as Bending on the press. */
export function deptStages(line: ProductLine, dept: string): string[] {
  if (dept === "Cutting / Bending" || (dept === "Bending" && line === "LV")) return ["Cutting", "Bending"];
  if (dept === "Pressing") return ["Pressing", "Bending"];
  return dept === "Welding" && line === "MB" ? ["Welding", ...MB_WSTEPS] : [dept];
}
export function stateOf(line: ProductLine, dept: string, came: CameIn): CellState {
  if (dept === "Delivery") return came.mtr ? "made" : "nopaper";
  const stages = deptStages(line, dept).map((s) => s.toLowerCase()), press = /press/i;
  if (came.papers.some((p) => p.line === line && stages.includes(p.stage.toLowerCase()) && (dept !== "Pressing" || press.test(p.stage) || press.test(p.machine)) && (dept !== "Bending" || line !== "MB" || !press.test(p.machine)))) return "made";
const owed = new Set(deptStages(line, dept).map((stage) => rowDept({ stage, machine: dept === "Pressing" ? "MB Press" : "", part: "", line })));
  return came.none.some((z) => owed.has(z.trim())) ? "nowork" : "nopaper";
}

const low = (s: string) => s.charAt(0).toLowerCase() + s.slice(1), part = (key: string) => componentName(key).toLowerCase();
/** What kept a department under its target: the components with pieces and no whole unit, with what they wait for; else
 *  the ones furthest under. */
function heldOf(line: ProductLine, dept: string, facts: readonly DeptFact[], waits: readonly DayWait[]): string {
  const short = facts.filter((f) => f.achieved !== null && f.achieved < 1), stages = deptStages(line, dept).map((s) => s.toLowerCase());
  const waiting = [...new Map(waits.filter((w) => w.line === line && stages.includes(w.stage.toLowerCase())).map((w) => [`${w.component}|${w.mo}`, w])).values()];
  const none = short.filter((f) => !f.units && f.pieces > 0).flatMap((f) => {
    const mine = waiting.filter((w) => w.component === f.component).slice(0, 2);
    return mine.length ? [`${f.units === 0 ? "no whole" : "the"} ${part(f.component)}: ${joined(mine.map((w) => `order ${w.mo.replace(/^.*\/MO\//, "")} ${low(w.says)}`))}`] : [];
  });
  if (none.length) return none.slice(0, 2).join("; ");
  const least = short.filter((f) => (f.units ?? 0) > 0 && f.target !== null && f.units! < f.target).sort((a, b) => a.units! - b.units!).slice(0, 3);
  return least.map((f, i) => `${part(f.component)} ${formatFigure(f.units!)}${i ? "" : ` whole units of ${formatFigure(f.target!)}`}`).join(", ");
}

export function dayDepts(x: { facts: readonly DeptFact[]; lines: readonly ProductLine[]; came: CameIn; waits: readonly DayWait[]; mtrTo: string | null; /** A day the factory works: an off day owes no paper. */ works: boolean }): DeptDayRow[] {
  return ROWS.map((row): DeptDayRow => {
    const cells = {} as DeptDayRow["cells"], says: string[] = [], silent: ProductLine[] = [];
    for (const line of x.lines) {
      cells[line] = row.depts.flatMap(([dept, word, stage]): DeptShare[] => {
        const facts = x.facts.filter((f) => GROUP[f.group] === line && f.dept === dept);
        if (!facts.length) return [];
        const came = stateOf(line, dept, x.came), state = came === "nopaper" && !x.works ? "nowork" : came, achieved = facts.find((f) => f.achieved !== null)?.achieved ?? null;
        if (state === "made") { const held = heldOf(line, dept, facts, x.waits); if (held) says.push(`${LINE_NAME[line]}${word ? ` (${word})` : ""}: ${held}`); }
        else if (x.works && state === "nopaper" && dept !== "Delivery" && !silent.includes(line)) silent.push(line);
        return [{ word, stage, state, share: state !== "made" || achieved === null ? null : Math.round(achieved * 100) }];
      });
    }
    if (silent.length) says.push(`No ${row.label.toLowerCase()} paper of the ${joined(silent.map((l) => LINE_WORD[l]))}`);
    if (row.key === "deliver" && x.works && !x.came.mtr) says.push(x.mtrTo ? `The last MTR row is of ${formatDayShort(x.mtrTo)}` : "The MTR has no row yet");
    return { key: row.key, label: row.label, cells, held: says.join(". ") };
  }).filter((r) => x.lines.some((l) => r.cells[l].length > 0));
}
