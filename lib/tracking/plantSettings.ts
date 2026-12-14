// The plant's settings as the engine reads them (TrackSettings) from Plant setup's and the Planning library's tables,
// and back (ADR 0083, #629: they were the planning sheet's Lists tab). Pure: lib/server/plantSettings.ts reads and
// writes the tables.
import type { TrackSettings } from "./engine/inputs/tables";
import { cellNumber, cellText } from "./cells";
import { PMAP_LINES } from "./partsMap";

/** The plant's off days when none is set: Friday (WORKDAY.INTL's mask Monday -> Sunday, 1 = off; the column's default). */
export const DEFAULT_OFF_DAYS = "0000100";
/** A mask the plant can work by: seven 0 / 1, not every day off (the column's CHECK). */
export const isOffDays = (w: string): boolean => /^[01]{7}$/.test(w) && w !== "1111111";

/** The tables' rows, as lib/server/plantSettings.ts selects them. */
export interface PlantSettingsRows {
  offDays: string;
  depts: readonly { name: string; area: string; sortOrder: number }[];
  papers: readonly { dept: string; line: string; dayPaper: boolean; nightPaper: boolean; sortOrder: number }[];
  machines: readonly { name: string; sortOrder: number }[];
  targets: readonly { line: string; perDay: number | null; sortOrder: number }[];
  components: readonly { line: string; name: string; perUnit: number | null; sortOrder: number }[];
  mtrItems: readonly { item: string; component: string; sortOrder: number }[];
  routes: readonly { bom: string; component: string; mo: string; decided: string }[];
}

const bySort = <T extends { sortOrder: number }>(xs: readonly T[]): T[] => [...xs].sort((a, b) => a.sortOrder - b.sortOrder);
const uniqNames = (xs: readonly string[]): string[] => {
  const seen = new Set<string>();
  return xs.filter((x) => { const k = x.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
};

/** The tables as the engine's settings: each list in its screen order; the panels' and boxes' parts are the MB, USS
 *  and PSS components (a name once); a component with no pieces per unit is a part, never a per-unit figure. */
export function settingsOfTables(t: PlantSettingsRows): TrackSettings {
  const comps = bySort(t.components);
  return {
    machines: bySort(t.machines).map((m) => m.name),
    txParts: comps.filter((c) => c.line === "TX").map((c) => c.name),
    lvParts: uniqNames(comps.filter((c) => c.line !== "TX").map((c) => c.name)),
    perUnit: comps.flatMap((c) => (c.perUnit === null ? [] : [{ line: c.line, part: c.name, perUnit: c.perUnit }])),
    targets: bySort(t.targets).map((x) => ({ line: x.line, target: x.perDay ?? "" })),
    offDays: t.offDays,
    mtrItems: bySort(t.mtrItems).map((m) => ({ item: m.item, part: m.component })),
    depts: bySort(t.depts).map((d) => ({ dept: d.name, area: d.area })),
    papers: bySort(t.papers).map((p) => ({ dept: p.dept, line: p.line, day: p.dayPaper, night: p.nightPaper })),
    routes: t.routes.map((r) => ({ bom: r.bom, part: r.component, mo: r.mo, why: r.decided })),
  };
}

const num = (c: unknown): number | null => { const n = cellNumber(c); return n !== null && n > 0 ? n : null; };
// the plan lines the settings name (the engine's words): the parts maps' lines, the box shop's three apart
const BOX_LINES = [...PMAP_LINES.LV, ...PMAP_LINES.MB];
const isLine = (l: string): boolean => PMAP_LINES.TR.includes(l) || BOX_LINES.includes(l);

/** The settings as the tables' rows (an inputs file's settings seeding an empty database): the lines the tables keep
 *  (TX, MB, USS, PSS); a TX part with no pieces per unit a TX component, a panel or box part none names an MB one. */
export function tablesOfSettings(s: TrackSettings): PlantSettingsRows {
  const components: { line: string; name: string; perUnit: number | null; sortOrder: number }[] = [];
  const order = (line: string, name: string) => {
    const list = line === "TX" ? s.txParts : s.lvParts, i = list.findIndex((p) => p.toLowerCase() === name.toLowerCase());
    return i >= 0 ? i : 1000 + components.length;
  };
  const has = (lines: readonly string[], name: string) => components.some((c) => lines.includes(c.line) && c.name.toLowerCase() === name.toLowerCase());
  for (const u of s.perUnit) {
    const line = u.line.trim().toUpperCase(), name = u.part.trim();
    if (isLine(line) && name && !has([line], name)) components.push({ line, name, perUnit: num(u.perUnit), sortOrder: order(line, name) });
  }
  s.txParts.forEach((p, i) => { if (p.trim() && !has(["TX"], p.trim())) components.push({ line: "TX", name: p.trim(), perUnit: null, sortOrder: i }); });
  s.lvParts.forEach((p, i) => { if (p.trim() && !has(BOX_LINES, p.trim())) components.push({ line: "MB", name: p.trim(), perUnit: null, sortOrder: i }); });
  // a department once (its first row), a blank name never: the table holds a name once
  const depts: { name: string; area: string; sortOrder: number }[] = [];
  const addDept = (name: string, area: string, sortOrder: number) => { if (name && !depts.some((d) => d.name === name)) depts.push({ name, area, sortOrder }); };
  s.depts.forEach((d, i) => { const area = d.area.trim().toUpperCase(); addDept(d.dept.trim(), ["TR", "LV"].includes(area) ? area : "", i); });
  for (const p of s.papers) addDept(p.dept.trim(), "", 10_000 + depts.length);
  return {
    offDays: isOffDays(cellText(s.offDays)) ? cellText(s.offDays) : DEFAULT_OFF_DAYS,
    depts,
    papers: s.papers.filter((p) => p.dept.trim() && isLine(p.line.toUpperCase())).map((p, i) => ({ dept: p.dept.trim(), line: p.line.toUpperCase(), dayPaper: p.day, nightPaper: p.night, sortOrder: i })),
    machines: [...new Set(s.machines.map((m) => m.trim()).filter(Boolean))].map((name, i) => ({ name, sortOrder: i })),
    targets: s.targets.filter((t) => isLine(t.line.toUpperCase())).map((t, i) => ({ line: t.line.toUpperCase(), perDay: typeof t.target === "number" && t.target >= 0 ? t.target : null, sortOrder: i })),
    components,
    mtrItems: s.mtrItems.filter((m) => m.item.trim() && cellText(m.part)).map((m, i) => ({ item: m.item.trim().toLowerCase(), component: cellText(m.part), sortOrder: i })),
    routes: s.routes.filter((r) => r.bom.trim() && r.part.trim() && r.mo.trim()).map((r) => ({ bom: r.bom.trim(), component: r.part.trim(), mo: r.mo.trim(), decided: r.why })),
  };
}
