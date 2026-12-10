// Trace's papers (audit LOG-5): the Log rows the engine itself placed on each order, as its Details tab lists them
// (`det`: a Log row goes to the MO it names, else to the oldest open MO of its BoM or FG, capped at what the MO needs),
// and each order's done figure per part and stage split into where it comes from, so a Trace adds up to the Plan
// Tracker's figure: opening (typed before the papers) + the papers placed on it + what a later stage or the MTR carries
// (a later stage done means this one is done; delivered per the MTR) = done. Pure: the engine's result in.
import { ENG, type Cell, type TrackOutput } from "./engine";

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
  /** The plan stage the row moves (a meter box's Grinding is Welding, its Pressing is Bending), and as the paper says. */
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
  /** Typed as done before the papers (the opening balance). */
  opening: number;
  /** The papers placed on the order (rows by themselves, and units made of part rows). */
  papers: number;
  /** Of them, the units made of part rows (each row of such a unit lists the unit, so its rows never add up to it). */
  partUnits: number;
  /** What a later stage or the MTR adds (the engine's floors): done - opening - papers. */
  carried: number;
  /** The plan's done cell: the Plan Tracker's figure. */
  done: number;
}

export interface EngineAllocation { rows: PlacedRow[]; figures: StageFigure[] }

const str = (c: unknown) => (c === undefined || c === null ? "" : String(c).trim());
const num = (c: unknown) => (typeof c === "number" && Number.isFinite(c) ? c : 0);
const tabOf = (key: string): PlanTab | null => { const t = key.split("-")[0].toUpperCase(); return t === "TX" || t === "MB" || t === "LV" ? t : null; };

/** The engine's Calc rows as it leaves them after a run (`_calc`): the figures each plan done cell is made of. */
interface CalcRow { A: Cell; F: Cell; G: Cell; I: Cell; pcol: Cell; Hn: number; ga?: number; AI: Cell; o?: { tab: PlanTab; r: number; key: string; AO?: Cell; AN?: Cell } }
const PLAN = ENG.PLAN as unknown as Record<PlanTab, { doneFrom: number }>;

/** The plan stage a paper's stage moves (the engine's: Grinding is a meter box's welding, Pressing its bending). */
const PLAN_STAGE: Record<string, string> = { grinding: "Welding", pressing: "Bending" };
export const planStage = (paperStage: string): string => PLAN_STAGE[paperStage.trim().toLowerCase()] ?? paperStage.trim();

/** Where each order's papers come from, off one engine run (the Plan Tracker's: to date, whole day). */
export function engineAllocation(out: TrackOutput): EngineAllocation {
  const rows: PlacedRow[] = [], ij = (out.logIJ ?? []) as Cell[][];
  let key = "", mo = "";
  for (const r of ((out.det?.rows ?? []) as Cell[][])) {
    // M: an order's page (col 1 its MO, col 12 its key); R: a Log row on it (col 9 = the Log's row number, header 1)
    if (r[0] === "M") { key = str(r[12]); mo = str(r[1]); continue; }
    const tab = tabOf(key);
    if (r[0] !== "R" || !tab || typeof r[9] !== "number") continue;
    const i = r[9] - 2, paperStage = str(r[3]);
    // the engine's Placed-on-MO words: units made of several rows ("×3 units", "×2 units (3 pcs each)")
    const shared = str(r[6]) !== "" || /×[\d,]+ units\b/.test(str(ij[i]?.[2]));
    rows.push({ i, key, mo, tab, part: str(r[5]), stage: planStage(paperStage), paperStage, qty: typeof r[8] === "number" ? r[8] : 0, shared, note: typeof r[8] === "number" ? "" : str(r[8]) });
  }
  // the rows by themselves per order, part and stage (part rows give units together: their own figure is apart)
  const own = new Map<string, number>();
  const at = (k: string, part: string, stage: string) => `${k}|${part.toLowerCase()}|${stage.toLowerCase()}`;
  for (const p of rows) if (!p.shared) own.set(at(p.key, p.part, p.stage), (own.get(at(p.key, p.part, p.stage)) ?? 0) + p.qty);
  const figures: StageFigure[] = [];
  for (const c of ((out._calc ?? []) as CalcRow[])) {
    const o = c.o, tab = o?.tab;
    if (!o || !tab || !PLAN[tab] || typeof c.pcol !== "number" || typeof c.I !== "number") continue;
    // TX bending is the cutting figure (D148): the Plan Tracker shows none, and its papers are the cutting rows'
    if (tab === "TX" && str(c.F) === "Bending") continue;
    // the plan's own cell: a stage the order does not have ('-') or buys in (OSP) has no figure
    const cell = (out.plans?.[tab]?.grid?.[o.r - 3] as Cell[] | undefined)?.[c.pcol - PLAN[tab].doneFrom];
    if (cell === "-" || cell === "OSP" || typeof c.AI !== "number") continue;
    const k = str(o.key).toLowerCase(), papers = num(c.ga), done = c.AI, opening = num(c.Hn);
    figures.push({
      key: k, mo: str(o.AO) || `SOI ${str(o.AN)}`, tab, part: str(c.G), stage: str(c.F),
      opening, papers, partUnits: Math.max(0, papers - (own.get(at(k, str(c.G), str(c.F))) ?? 0)), carried: Math.max(0, done - opening - papers), done,
    });
  }
  return { rows, figures };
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
  kind: "paper" | "opening" | "parts" | "carried" | "named";
  source: string;
  /** The Log row (its index), for a paper. */
  i: number | null;
}

const fmt = (n: number) => n.toLocaleString("en-US");

/** The Trace lines of some orders (`mos`, upper case) of one side (TX, or the panels and meter boxes): the papers the
 *  engine placed on them, the app's own placements (`extra`: the transformers' shot blasting), each figure's opening,
 *  part-row units and carried rest, and the papers that name one of them but went elsewhere (qty 0, where they went). */
export function traceEntries(a: EngineAllocation, log: readonly Cell[][], ij: readonly Cell[][], mos: ReadonlySet<string>, side: "TX" | "LV", extra: readonly { i: number; mo: string; part: string; qty: number }[] = []): TraceEntry[] {
  const mine = (tab: PlanTab, mo: string) => (side === "TX" ? tab === "TX" : tab !== "TX") && mos.has(mo.toUpperCase());
  const res: TraceEntry[] = [];
  const paper = (i: number, mo: string, qty: number, kind: TraceEntry["kind"], words: string[]): TraceEntry => {
    const r = log[i] ?? [], parts = str(r[8]), onPaper = num(r[6]);
    return {
      day: typeof r[0] === "number" ? r[0] : null, shift: str(r[1]), stage: str(r[2]), part: str(r[5]), mo, qty, kind, i,
      source: [str(r[1]), str(r[3]), parts ? `parts ${parts}` : "", onPaper !== qty ? `${fmt(onPaper)} on the paper` : "", ...words].filter(Boolean).join(" · "),
    };
  };
  const placedOn = new Set<string>();
  for (const p of a.rows) {
    if (!mine(p.tab, p.mo)) continue;
    placedOn.add(`${p.i}|${p.mo.toUpperCase()}`);
    // a row of parts lists the units it made with its other rows: counted once, on the figure's "units of part rows"
    res.push(paper(p.i, p.mo, p.shared ? 0 : p.qty, "paper", [p.shared && p.qty ? `${fmt(p.qty)} units with its other part rows` : "", p.note]));
  }
  for (const x of extra) if (mos.has(x.mo.toUpperCase())) { placedOn.add(`${x.i}|${x.mo.toUpperCase()}`); res.push(paper(x.i, x.mo, x.qty, "paper", [])); }
  for (const f of a.figures) {
    if (!mine(f.tab, f.mo)) continue;
    const line = (qty: number, kind: TraceEntry["kind"], source: string) => { if (qty > 0) res.push({ day: null, shift: "", stage: f.stage, part: f.part, mo: f.mo, qty, kind, source, i: null }); };
    line(f.opening, "opening", "Opening balance: done before the papers");
    line(f.partUnits, "parts", "Units made of part rows (each part row lists them)");
    line(f.carried, "carried", f.stage === "Delivery" ? "Delivered per the MTR" : "Counted from a later stage: done there means done here");
  }
  // a paper that names one of the orders but went to another (or nowhere): shown, counted where it went
  log.forEach((r, i) => {
    const mo = str(r[9]).toUpperCase();
    if (!mo || !mos.has(mo) || placedOn.has(`${i}|${mo}`) || typeof r[0] !== "number" || typeof r[6] !== "number") return;
    const where = /^shot blast/i.test(str(r[2])) ? "more than it has welded: on another order or not placed" : str(ij[i]?.[2]) || str(ij[i]?.[0]) || "not placed";
    res.push(paper(i, mo, 0, "named", [`names this MO, counted elsewhere: ${where}`]));
  });
  return res;
}
