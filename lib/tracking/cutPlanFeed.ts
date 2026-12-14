// The Machine plan's cuts from the tracking engine (owner 10-12: the accepted cutting plan is ticked by the papers, not
// by the old Daily log or by records typed on the plan). Pure: the engine's inputs and result in (its Log's Cutting rows
// and the MOs it put each row on, its parts map), each plan line's pieces cut out.
//
// A paper's row ticks the plan lines of its component (CF / TC / TN / CB / MB / AR) and BOM (the row's, else the BOM of
// the MO it is for), cut in the plan's window (from the plan's window start; for a plan a newer one replaced, until the
// day before that one's window starts):
//   • a whole-component row (no Parts #) cut its units of every part: each part's lines take units × the pieces one unit
//     takes of that part, on the MOs the engine placed the units on (else the MO the row names, else any MO);
//   • a parts row (Parts # 1, 3-5) cut its pieces of each part number: the lines of the part the parts map names for that
//     number (the paper's legend name and the library's names), on the MO the engine put the pieces on first (a row it
//     split over several MOs: each its units' pieces);
//   • among the lines that fit, the ones planned on the machine the row was cut on come first, then the earliest day; no
//     line takes past its pieces (less those carried from a plan it replaced). What fits no line is counted, not guessed.
import { PMAP_COLS as PM, logLines, partNos, type Cell, type LogPlacement, type TrackInputs, type TrackOutput } from "./engine";
import type { Item } from "@/lib/domain/constants";
import { cellKey, cellText } from "./cells";
import { TX_ITEM } from "./oldTracker";

/** The MOs a paper row is for (where the engine placed it, and the one it names) and its BoM: the row's own, else the
 *  BoM of the first of those MOs on the Plan Tracker ("" when none). */
export function rowOrders(r: Pick<CutLogRow, "placed" | "mo" | "bom">, bomOfMo: (mo: string) => string | null): { mos: string[]; bom: string } {
  const mos = [...new Set([...r.placed.map((p) => p.mo), ...(r.mo ? [r.mo] : [])])];
  return { mos, bom: r.bom || mos.map(bomOfMo).find(Boolean) || "" };
}

/** A part name compared: letters and digits only. */
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

const NAME_OF = Object.fromEntries(Object.entries(TX_ITEM).map(([n, i]) => [i, n])) as Record<Item, string>;

/** "1, 3-5" → [1, 3, 4, 5]; [] when empty; null when not readable: the engine's own reading, so a row the engine
 *  counts nowhere is counted nowhere here either. */
export const partNumbers = (v: Cell | undefined): number[] | null => partNos(v ?? "");

/** One cutting paper's row as the Machine plan reads it. */
export interface CutLogRow {
  /** The row's place in the Log. */
  at: number;
  day: number;
  /** The shift the paper names (Day / Night). */
  shift: string;
  machine: string;
  bom: string;
  item: Item;
  /** Part numbers of a parts row; null for whole components. */
  parts: number[] | null;
  qty: number;
  /** The MO the paper names (lower case), or "". */
  mo: string;
  /** The MOs the engine put it on (whole components: with their units). */
  placed: { mo: string; units: number | null }[];
}

/** One placement per MO, lower case (a plan row with no MO has none): a cell of several MOs gives its units to the last. */
const onEachMo = (p: LogPlacement) => p.mos.map((mo, i) => ({ mo: mo.toLowerCase(), units: i === p.mos.length - 1 ? p.units : null }));

/** The Log's valid transformer Cutting rows (the engine marks a valid row ✓ and its line TX). */
export function cutLogRows(inp: Pick<TrackInputs, "log">, out: TrackOutput): CutLogRow[] {
  const checks = out.result.logChecks;
  const rows: CutLogRow[] = [];
  logLines(inp.log).forEach((r, at) => {
    const item = TX_ITEM[cellKey(r.part)], qty = r.qty, day = r.date;
    if (!item || !/^cutting$/i.test(cellText(r.stage)) || typeof qty !== "number" || qty <= 0 || typeof day !== "number") return;
    const ck = checks[at];
    if (!ck?.check.startsWith("✓") || ck.line !== "TX") return;
    const parts = partNumbers(r.partsNo);
    if (parts === null) return; // unreadable Parts #: the engine counts it nowhere either
    rows.push({ at, day, shift: cellText(r.shift), machine: cellText(r.machine), bom: cellText(r.bom), item, parts: parts.length ? parts : null, qty, mo: cellKey(r.mo), placed: ck.placements.flatMap(onEachMo) });
  });
  return rows;
}

/** The part names the parts map gives a BOM's component's part number (the paper's legend name, the library's names). */
export function partNamesOf(pmap: readonly (readonly Cell[])[]): (bom: string, item: Item, no: number) => string[] {
  const by = new Map<string, string[]>(), groups: [string, string, number[]][] = [];
  for (const r of pmap) {
    if (typeof r[PM.partNo] !== "number") continue;
    const at = `${cellKey(r[PM.model])}|${cellKey(r[PM.component])}|`, k = at + r[PM.partNo];
    const names = [...cellText(r[PM.name]).split("/"), ...cellText(r[PM.libNames]).split("/")].map(norm).filter((x) => x.length >= 3);
    by.set(k, [...new Set([...(by.get(k) ?? []), ...names])]);
    const g = partNumbers(r[PM.group]);
    if (g?.length) groups.push([k, at, g]);
  }
  // a Part group's papers are its single parts' pieces (ADR 0100): it answers to their names too
  for (const [k, at, g] of groups) by.set(k, [...new Set([...(by.get(k) ?? []), ...g.flatMap((n) => by.get(at + n) ?? [])])]);
  return (bom, item, no) => by.get(`${bom.toLowerCase()}|${NAME_OF[item]}|${no}`) ?? [];
}

/** A plan line as the ticks read it. */
export interface CutLine {
  id: number;
  day: string; // ISO
  planMachine: string;
  model: string;
  mo: string;
  item: string;
  part: string;
  units: number;
  qtyPcs: number;
  carriedPcs: number;
  /** Day serial before which the line takes no paper (its plan's window start, when lines of several plans are read
   *  together, ADR 0032); none = the ctx window alone. */
  from?: number;
}

export interface LineCutsCtx {
  /** The plan code (planMachineCode) of the machine a paper names, or null. */
  planCodeOf: (machine: string) => string | null;
  partNames: (bom: string, item: Item, no: number) => string[];
  /** The BOM of an MO on the Plan Tracker (lower-case MO in), or null. */
  bomOfMo: (mo: string) => string | null;
  /** The plan's window (day serials, both ends counted); to null = no end. */
  from: number;
  to: number | null;
  /** A paper that names MOs, none of them on the lines, is left out instead of going to any line of its model. */
  ownMoOnly?: boolean;
}

/** Each plan line's pieces cut (by line id) from the papers, and the pieces of the plan's components (its models'
 *  items) no line took. */
export function lineCuts(lines: readonly CutLine[], rows: readonly CutLogRow[], ctx: LineCutsCtx): { cut: Map<number, number>; unmatched: number } {
  const cut = new Map<number, number>(lines.map((l) => [l.id, 0]));
  const room = (l: CutLine) => Math.max(0, l.qtyPcs - l.carriedPcs - (cut.get(l.id) ?? 0));
  // the pieces one unit takes of a part: the plan's own lines of that order's part
  const partOf = (l: CutLine) => `${cellKey(l.mo)}|${cellKey(l.model)}|${l.item.toUpperCase()}|${norm(l.part)}`;
  const acc = new Map<string, { pcs: number; units: number }>();
  for (const l of lines) { const a = acc.get(partOf(l)) ?? { pcs: 0, units: 0 }; a.pcs += l.qtyPcs; a.units += l.units; acc.set(partOf(l), a); }
  const perUnit = (l: CutLine) => { const a = acc.get(partOf(l)); return a && a.units > 0 ? a.pcs / a.units : 1; };

  // lines in the order they take a row's pieces: its MOs first, then those planned on its machine, then the earliest day
  const order = (ls: readonly CutLine[], mos: readonly string[], code: string | null) => [...ls].sort((a, b) =>
    Number(!mos.includes(cellKey(a.mo))) - Number(!mos.includes(cellKey(b.mo))) ||
    Number(a.planMachine !== code) - Number(b.planMachine !== code) ||
    a.day.localeCompare(b.day) || a.id - b.id);
  const give = (ls: readonly CutLine[], pcs: number) => {
    let left = pcs;
    for (const l of ls) {
      if (left <= 0) break;
      const n = Math.min(left, room(l));
      if (n > 0) { cut.set(l.id, (cut.get(l.id) ?? 0) + n); left -= n; }
    }
    return left;
  };

  let unmatched = 0;
  const inWindow = rows.filter((r) => r.day >= ctx.from && (ctx.to === null || r.day <= ctx.to)).sort((a, b) => a.day - b.day || a.at - b.at);
  for (const r of inWindow) {
    const { mos, bom: rowBom } = rowOrders(r, ctx.bomOfMo);
    const bom = rowBom.toLowerCase();
    const fits = bom ? lines.filter((l) => l.item.toUpperCase() === r.item && cellKey(l.model) === bom && (l.from ?? r.day) <= r.day) : [];
    if (!fits.length) continue; // not a component of this plan's
    if (ctx.ownMoOnly && mos.length && !fits.some((l) => mos.includes(cellKey(l.mo)))) { unmatched += r.qty; continue; }
    const code = ctx.planCodeOf(r.machine);
    // the lines of the MOs a row is for, when the plan has that order's component; else every line of the model
    const linesOf = (of: readonly string[]) => { const own = fits.filter((l) => of.includes(cellKey(l.mo))); return own.length ? own : fits; };

    if (r.parts) {
      const pool = linesOf(mos);
      for (const no of r.parts) {
        const names = ctx.partNames(bom, r.item, no);
        const ls = pool.filter((l) => { const p = norm(l.part); return p.length > 0 && names.some((x) => p === x || p.includes(x) || x.includes(p)); });
        if (!ls.length) { unmatched += r.qty; continue; }
        // a row the engine split over several orders: each takes the pieces of its units first
        let left = r.qty;
        const split = r.placed.filter((p) => p.units !== null && ls.some((l) => cellKey(l.mo) === p.mo));
        if (split.length > 1) {
          for (const p of split) {
            const mine = ls.filter((l) => cellKey(l.mo) === p.mo);
            const share = Math.min(left, Math.round(p.units! * perUnit(mine[0])));
            left -= share - give(order(mine, [p.mo], code), share);
          }
        }
        unmatched += give(order(ls, mos, code), left);
      }
      continue;
    }
    // whole components: the units each MO took (what the engine did not place goes to the MO named, else any)
    const placed = r.placed.filter((p): p is { mo: string; units: number } => p.units !== null);
    const rest = r.qty - placed.reduce((n, p) => n + p.units, 0);
    for (const c of [...placed, ...(rest > 0 ? [{ mo: r.mo, units: rest }] : [])]) {
      const byPart = new Map<string, CutLine[]>();
      for (const l of linesOf(c.mo ? [c.mo] : [])) byPart.set(norm(l.part), [...(byPart.get(norm(l.part)) ?? []), l]);
      for (const ls of byPart.values()) unmatched += give(order(ls, [c.mo], code), Math.round(c.units * perUnit(ls[0])));
    }
  }
  return { cut, unmatched };
}
