// Trace's papers (audit LOG-5): the Log rows the engine itself placed on each order, as its Details tab lists them
// (`det`: a Log row goes to the MO it names, else to the oldest open MO of its BoM or FG, capped at what the MO needs),
// and each order's done figure per part and stage split into where it comes from, so a Trace adds up to the Plan
// Tracker's figure: opening (typed before the papers) + the papers placed on it + what a later stage or the MTR carries
// (a later stage done means this one is done; delivered per the MTR) = done. Pure: the engine's result in.
import { ENG, IN_COUNT, logLines, planStageOf, traceFiguresOf, type Cell, type LogCheck, type TrackOutput } from "./engine";
import { cellNum as num, cellText } from "./cells";
import { formatQty } from "@/lib/domain/format";
import { normMo } from "@/lib/domain/mo";
import { isShotBlastStage } from "@/lib/domain/terms";
import { isWStep } from "@/lib/domain/rules/routing";

export type PlanTab = "TX" | "MB" | "LV";

/** One Log row on one order. */
export interface PlacedRow {
  /** The row's index in the engine's Log (inputs.log). */
  i: number;
  /** The order (its plan key, lower case: 'tx-12') and its MO. */
  key: string;
  mo: string;
  tab: PlanTab;
  part: string;
  /** The plan stage the row moves (a meter box's last welding step is Welding, its Pressing is Bending), and as the paper says. */
  stage: string;
  paperStage: string;
  /** Units the row gave this order (0 when it gave none: a part row whose unit is not complete, or a row that names
   *  the order and counts nowhere). A row of parts (Parts #, or pieces counted as boxes) gives units together with its
   *  other rows, each of them listing the units: `shared`. */
  qty: number;
  shared: boolean;
  /** The engine's word when the row gave no units of its own ("unit not complete yet", "3 not placed"). */
  note: string;
}

/** An order's done figure of one part at one stage, and where it comes from. */
export interface StageFigure {
  key: string;
  mo: string;
  tab: PlanTab;
  part: string;
  stage: string;
  /** Typed as done before the papers (the opening balance), or the count in force (ADR 0055). */
  opening: number;
  /** The day the count in force counts to (serial); null: the opening was typed, no count. */
  countedTo: number | null;
  /** The papers placed on the order (rows by themselves, and units made of part rows). */
  papers: number;
  /** Of them, the units made of part rows (each row of such a unit lists the unit, so its rows never add up to it). */
  partUnits: number;
  /** What a later stage or the MTR adds (the engine's floors): done - opening - papers. */
  carried: number;
  /** The plan's done cell: the Plan Tracker's figure. */
  done: number;
}

/** `upTo` = the run's report day (serial): the papers after it are on no order's page (ADR 0143); null = every paper. */
export interface EngineAllocation { rows: PlacedRow[]; figures: StageFigure[]; upTo?: number | null }

const tabOf = (key: string): PlanTab | null => { const t = key.split("-")[0].toUpperCase(); return t === "TX" || t === "MB" || t === "LV" ? t : null; };

/** The engine's Calc rows as it leaves them after a run (`_calc`): the figures each plan done cell is made of. */
const PLAN = ENG.PLAN as unknown as Record<PlanTab, { doneFrom: number }>;

/** The plan stage a placed row's stage moves: the engine's map (planStageOf); a placed row is never a welding step, so
 *  its meter-box welding step is the one closing its welding (Grinding, a door's Stud Welding up to 20-12: ADR 0116, 0128). */
export const planStage = (paperStage: string): string => { const s = paperStage.trim(); return cellText(isWStep(s) ? "Welding" : planStageOf(s)); };

/** Where each order's papers come from, off one engine run (the Plan Tracker's: to date, whole day). */
export function engineAllocation(out: TrackOutput): EngineAllocation {
  const rows: PlacedRow[] = [], checks = out.result.logChecks;
  let key = "", mo = "";
  for (const r of ((out.det?.rows ?? []) as Cell[][])) {
    // M: an order's page (col 1 its MO, col 12 its key); R: a Log row on it (col 9 = the Log's row number, header 1)
    if (r[0] === "M") { key = cellText(r[12]); mo = cellText(r[1]); continue; }
    const tab = tabOf(key);
    if (r[0] !== "R" || !tab || typeof r[9] !== "number") continue;
    const i = r[9] - 2, paperStage = cellText(r[3]);
    // units made of several rows or of several pieces each: the engine says so by name (byUnits)
    const shared = cellText(r[6]) !== "" || !!checks[i]?.byUnits;
    rows.push({ i, key, mo, tab, part: cellText(r[5]), stage: planStage(paperStage), paperStage, qty: typeof r[8] === "number" ? r[8] : 0, shared, note: typeof r[8] === "number" ? "" : cellText(r[8]) });
  }
  // the rows by themselves per order, part and stage (part rows give units together: their own figure is apart)
  const own = new Map<string, number>();
  const at = (k: string, part: string, stage: string) => `${k}|${part.toLowerCase()}|${stage.toLowerCase()}`;
  for (const p of rows) if (!p.shared) own.set(at(p.key, p.part, p.stage), (own.get(at(p.key, p.part, p.stage)) ?? 0) + p.qty);
  const figures: StageFigure[] = [];
  for (const c of traceFiguresOf(out)) {
    const tab = c.tab as PlanTab;
    if (!PLAN[tab] || typeof c.planCol !== "number" || typeof c.qty !== "number") continue;
    // TX bending is the cutting figure (D148): the Plan Tracker shows none, and its papers are the cutting rows'
    if (tab === "TX" && cellText(c.stage) === "Bending") continue;
    // the plan's own cell: a stage the order does not have ('-') or buys in (OSP) has no figure
    const cell = (out.plans?.[tab]?.grid?.[c.rowIdx - 3] as Cell[] | undefined)?.[c.planCol - PLAN[tab].doneFrom];
    if (cell === "-" || cell === "OSP" || typeof c.done !== "number") continue;
    const k = cellText(c.key).toLowerCase(), papers = num(c.papers), done = c.done, opening = num(c.opening);
    figures.push({
      key: k, mo: cellText(c.mo) || `SOI ${cellText(c.soi)}`, tab, part: cellText(c.part), stage: cellText(c.stage),
      opening, countedTo: typeof c.countedTo === "number" ? c.countedTo : null, papers, partUnits: Math.max(0, papers - (own.get(at(k, cellText(c.part), cellText(c.stage))) ?? 0)), carried: Math.max(0, done - opening - papers), done,
    });
  }
  return { rows, figures, upTo: out.dash.raw.rd };
}

/** One line of an order's Trace: a paper on it, or where the rest of its figure comes from. Every line's qty counts
 *  toward the order's figure of its part and stage, so the lines of a part and stage add up to the Plan Tracker's. */
export interface TraceEntry {
  /** The paper's day (serial); null for a line no paper made (the opening, what a later stage carries). */
  day: number | null;
  shift: string;
  /** The stage as the paper writes it (the plan stage for the other lines), and the part. */
  stage: string;
  part: string;
  mo: string;
  qty: number;
  /** A paper's Parts # (part rows of a Parts Map) and the pieces it wrote: what the part made, as the paper says
   *  ("" and null on a line no paper made). */
  partsNo: string;
  pieces: number | null;
  /** The machine the paper names ("" on a line no paper made, or a paper with none). */
  machine: string;
  kind: "paper" | "opening" | "parts" | "carried" | "named";
  source: string;
  /** The Log row (its index), for a paper. */
  i: number | null;
}


/** The Trace lines of some orders (`mos`, upper case) of one side (TX, or the panels and meter boxes): the papers the
 *  engine placed on them, the app's own placements (`extra`: the transformers' shot blasting), each figure's opening,
 *  part-row units and carried rest, and the papers that name one of them but went elsewhere (qty 0, where they went). */
export function traceEntries(a: EngineAllocation, log: readonly Cell[][], checks: readonly LogCheck[], mos: ReadonlySet<string>, side: "TX" | "LV", extra: readonly { i: number; mo: string; part: string; qty: number }[] = []): TraceEntry[] {
  const mine = (tab: PlanTab, mo: string) => (side === "TX" ? tab === "TX" : tab !== "TX") && mos.has(mo.toUpperCase());
  const res: TraceEntry[] = [], lines = logLines(log as Cell[][]);
  const paper = (i: number, mo: string, qty: number, kind: TraceEntry["kind"], words: string[]): TraceEntry => {
    const r = lines[i], parts = cellText(r?.partsNo), onPaper = num(r?.qty);
    return {
      day: typeof r?.date === "number" ? r.date : null, shift: cellText(r?.shift), stage: cellText(r?.stage), part: cellText(r?.part), mo, qty, kind, i,
      partsNo: parts, pieces: onPaper, machine: cellText(r?.machine),
      // the Parts # and the pieces (#453) and the machine (#475) have their own columns
      source: [cellText(r?.shift), ...words].filter(Boolean).join(" · "),
    };
  };
  const placedOn = new Set<string>();
  for (const p of a.rows) {
    if (!mine(p.tab, p.mo)) continue;
    placedOn.add(`${p.i}|${p.mo.toUpperCase()}`);
    // a row of parts lists the units it made with its other rows: counted once, on the figure's "units of part rows"
    res.push(paper(p.i, p.mo, p.shared ? 0 : p.qty, "paper", [p.shared && p.qty ? `${formatQty(p.qty)} units with its other part rows` : "", p.note]));
  }
  for (const x of extra) if (mos.has(x.mo.toUpperCase())) { placedOn.add(`${x.i}|${x.mo.toUpperCase()}`); res.push(paper(x.i, x.mo, x.qty, "paper", [])); }
  for (const f of a.figures) {
    if (!mine(f.tab, f.mo)) continue;
    const line = (qty: number, kind: TraceEntry["kind"], source: string) => { if (qty > 0) res.push({ day: null, shift: "", stage: f.stage, part: f.part, mo: f.mo, qty, partsNo: "", pieces: null, machine: "", kind, source, i: null }); };
    line(f.opening, "opening", f.countedTo === null ? "Opening balance: done before the papers" : `Count of ${ENG.fmtDM(f.countedTo)}: done by the end of that day, counted on the floor`);
    line(f.partUnits, "parts", "Units made of part rows (each part row lists them)");
    line(f.carried, "carried", f.stage === "Delivery" ? "Delivered per the MTR" : "Counted from a later stage: done there means done here");
  }
  // a paper that names one of the orders but went to another (or nowhere): shown, counted where it went
  lines.forEach((r, i) => {
    const mo = normMo(r.mo);
    if (!mo || !mos.has(mo) || placedOn.has(`${i}|${mo}`) || typeof r.date !== "number" || typeof r.qty !== "number" || (typeof a.upTo === "number" && r.date > a.upTo)) return;
    const where = isShotBlastStage(cellText(r.stage)) ? "more than this order takes: on another order or not placed" : checks[i]?.placed || checks[i]?.check || "not placed";
    res.push(paper(i, mo, 0, "named", [where.startsWith(IN_COUNT) ? where : `names this MO, counted elsewhere: ${where}`]));
  });
  return res;
}
