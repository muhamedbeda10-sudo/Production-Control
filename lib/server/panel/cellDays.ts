import "server-only";
import { componentName } from "@/lib/domain/componentName";
import { screenLineOf, type ProductLine } from "@/lib/domain/lines";
import { prisma } from "@/lib/db";
import { shiftFacts } from "@/lib/server/facts";

// One cell of the Daily report over the days (ADR 0145): what a station made of a component, day by day, off the stored
// facts of each day's own run. Read as stored; a day not recorded has no row.

export interface CellDay { day: string; /** Units where the cell counts them, else its pieces. */ n: number; pieces: boolean; target: number | null }
export interface CellOf { line: ProductLine; stage: string; component: string; /** One department of the stage; without it a day is the stage's, all its departments together. */ dept?: string }
/** The engine's word for a line in the day's figures. */
export const FACT_GROUP: Record<ProductLine, string> = { TR: "TX", LV: "LV", MB: "MB" };
export const lineOfGroup = (group: string): ProductLine => screenLineOf(group) ?? "TR";

const same = (component: string, label: string, name: string) => [component, label, componentName(component)].some((x) => { const [a, b] = [x.toLowerCase(), name.toLowerCase()]; return a === b || a.startsWith(`${b} `) || b.startsWith(`${a} `); });

export async function cellDays(of: CellOf, from: string, to: string): Promise<CellDay[]> {
  // the last day is made current first; the days before are rebuilt behind the page's back
  await shiftFacts(to, "");
  const rows = await prisma.factDept.findMany({ where: { shift: "", group: FACT_GROUP[of.line], stage: of.stage, ...(of.dept ? { dept: of.dept } : {}), day: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) } }, orderBy: [{ day: "asc" }, { id: "asc" }], select: { day: true, component: true, label: true, units: true, pieces: true, target: true } });
  const mine = rows.filter((r) => same(r.component, r.label, of.component)), units = mine.some((r) => r.units !== null);
  // two departments can stand at one stage (a meter box is bent and pressed): a day is one bar
  const days = new Map<string, CellDay>();
  for (const r of mine) {
    const day = r.day.toISOString().slice(0, 10), was = days.get(day), n = units ? r.units ?? 0 : r.pieces;
    days.set(day, { day, n: (was?.n ?? 0) + n, pieces: !units, target: units ? was?.target ?? r.target : null });
  }
  return [...days.values()];
}
