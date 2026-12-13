// The plant's settings as the engine reads them (TrackSettings) from Plant setup's and the Planning library's tables,
// and back (ADR 0083, #629: they were the planning sheet's Lists tab). Pure: lib/server/plantSettings.ts reads and
// writes the tables.
import type { TrackSettings } from "./engine/inputs/tables";

/** The plan lines the settings name (the engine's words: a transformer plan, a meter box plan, the LV panels' two). */
export const SETTING_LINES = ["TX", "MB", "USS", "PSS"] as const;
export type SettingLine = (typeof SETTING_LINES)[number];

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

const num = (c: unknown): number | null => (typeof c === "number" && Number.isFinite(c) && c > 0 ? c : null);
const isLine = (l: string): l is SettingLine => (SETTING_LINES as readonly string[]).includes(l);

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
  s.lvParts.forEach((p, i) => { if (p.trim() && !has(["MB", "USS", "PSS"], p.trim())) components.push({ line: "MB", name: p.trim(), perUnit: null, sortOrder: i }); });
  const depts = s.depts.map((d, i) => ({ name: d.dept.trim(), area: ["TR", "LV"].includes(d.area.trim().toUpperCase()) ? d.area.trim().toUpperCase() : "", sortOrder: i }));
  for (const p of s.papers) if (!depts.some((d) => d.name === p.dept)) depts.push({ name: p.dept, area: "", sortOrder: 10_000 + depts.length });
  return {
    offDays: /^[01]{7}$/.test(String(s.offDays)) && s.offDays !== "1111111" ? String(s.offDays) : "0000100",
    depts,
    papers: s.papers.filter((p) => isLine(p.line.toUpperCase())).map((p, i) => ({ dept: p.dept, line: p.line.toUpperCase(), dayPaper: p.day, nightPaper: p.night, sortOrder: i })),
    machines: [...new Set(s.machines.map((m) => m.trim()).filter(Boolean))].map((name, i) => ({ name, sortOrder: i })),
    targets: s.targets.filter((t) => isLine(t.line.toUpperCase())).map((t, i) => ({ line: t.line.toUpperCase(), perDay: typeof t.target === "number" && t.target >= 0 ? t.target : null, sortOrder: i })),
    components,
    mtrItems: s.mtrItems.filter((m) => m.item.trim() && String(m.part ?? "").trim()).map((m, i) => ({ item: m.item.trim().toLowerCase(), component: String(m.part).trim(), sortOrder: i })),
    routes: s.routes.filter((r) => r.bom.trim() && r.part.trim() && r.mo.trim()).map((r) => ({ bom: r.bom.trim(), component: r.part.trim(), mo: r.mo.trim(), decided: r.why })),
  };
}
