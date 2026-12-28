// The plant's settings as the engine reads them (TrackSettings) from Plant setup's and the Configuration's tables,
// and back (ADR 0083, #629: they were the planning sheet's Lists tab). Pure: lib/server/plantSettings.ts reads and
// writes the tables.
import type { TrackSettings } from "./engine/inputs/tables";
import { cellNumber, cellText } from "./cells";
import { PMAP_LINES } from "./partsMap";
import { DEFAULT_OFF_DAYS, isOffDays } from "@/lib/domain/shifts";
import { isShopLine } from "@/lib/domain/lines";
import { SETTING_LINES } from "@/lib/domain/planLibrary";
import type { ProgramRow } from "@/lib/domain/rules/cuttingPrograms";
import type { RouteStep } from "@/lib/domain/rules/routing";
import type { TargetRow } from "@/lib/domain/rules/targets";

/** The tables' rows, as lib/server/plantSettings.ts selects them. */
export interface PlantSettingsRows {
  offDays: string;
  depts: readonly { name: string; area: string; sortOrder: number }[];
  papers: readonly { dept: string; line: string; dayPaper: boolean; nightPaper: boolean; sortOrder: number }[];
  machines: readonly { name: string; sortOrder: number }[];
  /** the targets a day (#1011): stage / component / machine / days "" = any / no bound */
  targets: readonly { line: string; stage: string; component: string; machine: string; perDay: number | null; fromDay: string; toDay: string; sortOrder: number }[];
  components: readonly { line: string; name: string; perUnit: number | null; sortOrder: number }[];
  mtrItems: readonly { item: string; component: string; setPart: string; sortOrder: number }[];
  routes: readonly { bom: string; component: string; mo: string; decided: string }[];
  /** Routing (#762), in its line / component / part / step order. */
  routing: readonly RouteStep[];
  /** The panels' cutting programs (ADR 0150), in their project / number order. */
  programs: readonly ProgramRow[];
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
    // a target's narrowing and days only when set (an undated line target reads as the Lists tab's)
    targets: bySort(t.targets).map((x) => ({
      line: x.line, ...(x.stage ? { stage: x.stage } : {}), ...(x.component ? { component: x.component } : {}), ...(x.machine ? { machine: x.machine } : {}),
      ...(x.fromDay ? { from: x.fromDay } : {}), ...(x.toDay ? { to: x.toDay } : {}), target: x.perDay ?? "",
    })),
    offDays: t.offDays,
    mtrItems: bySort(t.mtrItems).map((m) => ({ item: m.item, part: m.component, ...(m.setPart.trim() ? { set: m.setPart.trim() } : {}) })),
    depts: bySort(t.depts).map((d) => ({ dept: d.name, area: d.area })),
    papers: bySort(t.papers).map((p) => ({ dept: p.dept, line: p.line, day: p.dayPaper, night: p.nightPaper })),
    routes: t.routes.map((r) => ({ bom: r.bom, part: r.component, mo: r.mo, why: r.decided })),
    routing: t.routing,
    programs: t.programs,
  };
}

/** The engine's targets as the rule's rows (lib/domain/rules/targets.ts): a number target, else none set. */
export const targetRows = (t: TrackSettings["targets"]): TargetRow[] =>
  t.map((x) => ({ ...x, perDay: typeof x.target === "number" && x.target >= 0 ? x.target : null }));

const num = (c: unknown): number | null => { const n = cellNumber(c); return n !== null && n > 0 ? n : null; };
// the plan lines the settings name (the engine's words), the box shop's three apart
const BOX_LINES = [...PMAP_LINES.LV, ...PMAP_LINES.MB];
const isLine = (l: string): boolean => (SETTING_LINES as readonly string[]).includes(l);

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
  s.depts.forEach((d, i) => { const area = d.area.trim().toUpperCase(); addDept(d.dept.trim(), isShopLine(area) ? area : "", i); });
  for (const p of s.papers) addDept(p.dept.trim(), "", 10_000 + depts.length);
  return {
    offDays: isOffDays(cellText(s.offDays)) ? cellText(s.offDays) : DEFAULT_OFF_DAYS,
    depts,
    papers: s.papers.filter((p) => p.dept.trim() && isLine(p.line.toUpperCase())).map((p, i) => ({ dept: p.dept.trim(), line: p.line.toUpperCase(), dayPaper: p.day, nightPaper: p.night, sortOrder: i })),
    machines: [...new Set(s.machines.map((m) => m.trim()).filter(Boolean))].map((name, i) => ({ name, sortOrder: i })),
    targets: s.targets.filter((t) => isLine(t.line.toUpperCase())).map((t, i) => ({
      line: t.line.toUpperCase(), stage: t.stage ?? "", component: t.component ?? "", machine: t.machine ?? "",
      perDay: typeof t.target === "number" && t.target >= 0 ? t.target : null, fromDay: t.from ?? "", toDay: t.to ?? "", sortOrder: i,
    })),
    components,
    mtrItems: s.mtrItems.filter((m) => m.item.trim() && cellText(m.part)).map((m, i) => ({ item: m.item.trim().toLowerCase(), component: cellText(m.part), setPart: (m.set ?? "").trim(), sortOrder: i })),
    routes: s.routes.filter((r) => r.bom.trim() && r.part.trim() && r.mo.trim()).map((r) => ({ bom: r.bom.trim(), component: r.part.trim(), mo: r.mo.trim(), decided: r.why })),
    routing: s.routing,
    programs: s.programs ?? [],
  };
}
