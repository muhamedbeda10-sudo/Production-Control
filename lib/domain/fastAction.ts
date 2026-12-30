import FORM_ROWS from "./fastActionForm.json";
import { LV_BENDS_ALONE_FROM } from "@/lib/domain/rules/lvBending";
import { planStageOf } from "@/lib/domain/rules/routing";

// The daily Fast Action Meeting sheet (#1443): 22 fixed rows of stations, each with its target, what it made on the day, a
// note of what that is and the remarks a person types. What a row counts and how its note is worded were read off the
// sheets Beda filled by hand (23 to 28-12). Pure: the rows it is handed are the recorded ones and the Daily Report's.

/** The cells a person may type over, as the sheet's heads name them. */
export const FAST_FIELDS = {
  target: "Target", actual: "Actual", kva: "Average KVA", note: "Dual / single average", production: "Production / plan remarks", action: "Action",
  material: "Material shortage", maintenance: "Maintenance", quality: "Quality",
} as const;
export type FastField = keyof typeof FAST_FIELDS;
export const FAST_FIELD_IDS = Object.keys(FAST_FIELDS) as FastField[];
/** What the day itself says: typed for its own day only. The other cells stay for the days after until they are changed. */
const OF_THE_DAY: ReadonlySet<FastField> = new Set(["actual", "kva", "note"]);
export const staysOn = (f: FastField): boolean => !OF_THE_DAY.has(f);
/** A cell of figures: a number, a dash, or nothing. */
export const isFigure = (f: FastField): boolean => f === "target" || f === "actual" || f === "kva";
export const FAST_MAX = 200;

export interface FastEntry { line: string; stage: string; machine: string; fg: string; part: string; partsNo: string; qty: number | null }
export interface FastDept { line: string; dept: string; label: string; units: number | null; pieces: number | null; /** Its target a day, and the share of it the department made. */ target?: number | null; achieved?: number | null }
export interface FastFrom {
  /** The day's recorded rows and its extra work, voided ones left out. */ entries: readonly FastEntry[]; extra: readonly FastEntry[];
  /** The Daily Report's department cells of the whole day. */ depts: readonly FastDept[];
  /** The FGs the plans make as CT meter boxes. */ ct: ReadonlySet<string>;
}
interface Made { /** Null = there is nothing to say it by. */ qty: number | null; note?: string }

interface Count {
  /** What it made. */ made?: (f: FastFrom) => Made;
  /** The recorded rows that say its papers are in: with none the cell stays empty, never 0. */ papers?: (f: FastFrom) => boolean;
  /** Written where it made nothing. */ none?: string;
  /** It shows the figure of another row, and the note the app gives it: the same pieces, one station on. */ as?: string;
  /** The first day it no longer does, and counts by its own `made`. */ alone?: string;
}
type RowDef = (typeof FORM_ROWS)[number] & Count;

const sum = (rows: readonly FastEntry[]) => rows.reduce((n, r) => n + (r.qty ?? 0), 0);
const of = (f: FastFrom, line: string, stage: string) => f.entries.filter((e) => e.line === line && e.stage === stage);
const came = (line: string, stage: string) => (f: FastFrom) => f.entries.some((e) => e.line === line && planStageOf(e.stage) === stage);
/** The parts in the words of the sheet. */
const PART_SAID: Readonly<Record<string, string>> = { BODY: "Box", "M. D.": "M.D", "IN. D. T": "I.T.D", "IN. D. B": "I.B.D", Glass: "G.H", "HNG COV": "Hinge Cover", BOTT: "Bottom Cover", Aluminum: "insulation cover", "Core Frame": "Core", "Arrester Bracket": "Arrester" };
const wordOf = (d: FastDept) => PART_SAID[d.label] ?? d.label;
/** What a department made of each component but `own`, the most first: whole units, or the pieces of one with no unit. */
const madeOf = (f: FastFrom, line: string, dept: string, own: readonly string[] = []) => f.depts.filter((d) => d.line === line && d.dept === dept && !own.includes(d.label) && ((d.units ?? 0) > 0 || (d.pieces ?? 0) > 0))
  .sort((a, b) => Number(!a.units) - Number(!b.units) || (b.units || b.pieces || 0) - (a.units || a.pieces || 0)).map((d) => `${d.units ? d.units : `${d.pieces} pcs`} ${wordOf(d)}`);
/** A figure of one component, with the others the department made beside it; alone, it needs no words. */
const withRest = (f: FastFrom, qty: number, word: string, line: string, dept: string, own: readonly string[]): Made => {
  const rest = madeOf(f, line, dept, own);
  return { qty, note: rest.length ? [...(qty ? [`${qty} ${word}`] : []), ...rest].join(" , ") : "" };
};
/** Whole units of a department's component, as the Daily Report has them. `rest` = the note names its other components too,
 *  those with a row of their own (`apart`) left out. */
const units = (line: string, dept: string, label: string, rest = false, apart: readonly string[] = []) => (f: FastFrom): Made => {
  const qty = f.depts.find((d) => d.line === line && d.dept === dept && d.label === label)?.units ?? 0;
  return rest ? withRest(f, qty, PART_SAID[label] ?? label, line, dept, [label, ...apart]) : { qty };
};
/** A whole department in one figure: the share of its target the Daily Report gives it (Achieved: each component up to its
 *  own target), in units a day. 40% of 30 = 12. The note says what it is made of. */
const department = (line: string, dept: string) => (f: FastFrom): Made => {
  const cells = f.depts.filter((d) => d.line === line && d.dept === dept && d.units !== null && (d.target ?? 0) > 0), share = cells.find((d) => typeof d.achieved === "number")?.achieved ?? null;
  // the units first, to a millionth: a share is a rounded fraction, and 87 units over six must read 14.5
  const made = Math.round((share ?? 0) * cells.reduce((n, d) => n + d.target!, 0) * 1e6) / 1e6;
  return { qty: share === null ? null : Math.round(made / cells.length), note: madeOf(f, line, dept).join(" , ") };
};
/** The figure is the part made most, the glass holder aside (small, and in its thousands); the note names every part, that
 *  one first and the glass holder last. One part alone is named with no figure. */
function partsOf(dept: string) {
  return (f: FastFrom): Made => {
    const made = f.depts.filter((d) => d.line === "MB" && d.dept === dept && (d.pieces ?? 0) > 0)
      .sort((a, b) => Number(a.label === "Glass") - Number(b.label === "Glass") || (b.pieces ?? 0) - (a.pieces ?? 0));
    return { qty: made[0]?.pieces ?? 0, note: made.length === 1 ? wordOf(made[0]) : made.map((d) => `${d.pieces} ${wordOf(d)}`).join(" , ") };
  };
}
const boxes = (f: FastFrom, ct: boolean) => sum(of(f, "MB", "Welding").filter((e) => e.part === "BODY" && f.ct.has(e.fg) === ct));
const onLaser = (f: FastFrom): Made => {
  // a row of the blanking laser with no Parts # is the box itself
  const body = (no: string) => of(f, "MB", "Cutting").filter((e) => e.part === "BODY" && e.partsNo.trim() === no);
  const box = sum([...body("1"), ...body("")].filter((e) => /^blanking/i.test(e.machine))), top = sum(body("2"));
  return { qty: box, note: top ? `${box ? `${box} BOX , ` : ""}${top} top plate` : box ? "BOX" : "" };
};
const onPunch = (f: FastFrom): Made => {
  const cut = of(f, "MB", "Cutting").filter((e) => /^punch/i.test(e.machine) && !(e.part === "BODY" && e.partsNo.trim() === "2")), parts = [...new Set(cut.map((e) => e.part))];
  const said = parts.map((p) => ({ word: PART_SAID[p] ?? p, qty: sum(cut.filter((e) => e.part === p)) })).sort((a, b) => b.qty - a.qty);
  return { qty: sum(cut), note: said.length === 1 ? said[0].word : said.map((p) => `${p.qty} ${p.word}`).join(" , ") };
};
const beside = (stage: string, part: RegExp) => (f: FastFrom): Made => ({ qty: sum(f.extra.filter((e) => e.stage === stage && part.test(e.part))) });

const COUNTS: Readonly<Record<string, Count>> = {
  "tx-laser": { made: department("TR", "Cutting / Bending"), papers: came("TR", "Cutting") },
  "fp-cutting": { made: () => ({ qty: 0 }), none: "-" },
  "mb-laser": { made: onLaser, papers: came("MB", "Cutting") },
  "lv-cutting": { made: units("LV", "Cutting", "ENCLOSURE"), papers: came("LV", "Cutting") },
  "mb-punch": { made: onPunch },
  "lv-channels": { as: "lv-cutting" },
  "tx-channels": { as: "tx-laser" },
  "tx-bending": { as: "tx-laser" },
  "mb-bending": { made: partsOf("Bending"), papers: (f) => f.entries.some((e) => e.line === "MB" && e.stage === "Bending") },
  "lv-bending": { as: "lv-cutting", alone: LV_BENDS_ALONE_FROM, made: units("LV", "Bending", "ENCLOSURE"), papers: came("LV", "Bending") },
  "tx-fins": { made: units("TR", "Welding", "Fins"), papers: (f) => f.entries.some((e) => e.line === "TR" && e.part === "Fins") },
  "mb-pressing": { made: partsOf("Pressing") },
  "tx-welding": { made: units("TR", "Welding", "Tank", true, ["Fins"]), papers: (f) => f.entries.some((e) => e.line === "TR" && e.stage === "Welding" && e.part !== "Fins") },
  "lv-welding": { made: units("LV", "Welding", "ENCLOSURE"), papers: came("LV", "Welding") },
  "mb-welding": { made: (f) => withRest(f, boxes(f, false), PART_SAID.BODY, "MB", "Welding", ["BODY"]), papers: came("MB", "Welding") },
  "ct-welding": { made: (f) => ({ qty: boxes(f, true) }), none: "-" },
  "skid": { made: beside("Shot Blasting", /skid base/i), papers: came("TR", "Shot Blasting") },
  "tx-blasting": { made: units("TR", "Shot Blasting", "Tank", true), papers: came("TR", "Shot Blasting") },
  "tx-painting": { made: units("TR", "Painting", "Tank", true), papers: came("TR", "Painting") },
  "mb-painting": { made: units("MB", "Painting", "BODY", true), papers: came("MB", "Painting") },
  "lv-painting": { made: units("LV", "Painting", "ENCLOSURE"), none: "-" },
  "fp-doors": { made: beside("Painting", /\b(5|five)[\s-]*w(ay)?\b(?!.*\b(lock|support|handle|bracket)).*door/i) },
};
/** The sheet's rows in their order: its own words and targets (fastActionForm.json; its Excel form is in data/forms) with what each counts. */
export const FAST_ROWS: readonly RowDef[] = FORM_ROWS.map((r) => ({ ...r, ...COUNTS[r.id] }));

export interface TypedCell { day: string; row: string; field: string; value: string }
export type FastCells = Record<FastField, string>;
export interface FastRow {
  id: string; section: string; centre: string; name: string; work: string;
  /** What stands in each cell. */ cells: FastCells;
  /** What each cell would hold with nothing typed on this very day: the app's figure, or a remark that stayed. */ own: FastCells;
  /** The cells typed on this day. */ typed: FastField[];
}

/** The sheet of a day. `typed` = every cell typed on the day or before it. */
export function fastSheet(day: string, from: FastFrom, typed: readonly TypedCell[]): FastRow[] {
  const at = new Map<string, FastRow>();
  const latest = (row: string, f: FastField) => typed.filter((c) => c.row === row && c.field === f && c.day < day)
    .reduce<TypedCell | null>((a, c) => (!a || c.day > a.day ? c : a), null);
  for (const def of FAST_ROWS) {
    const app = { target: def.target, actual: "", kva: "", note: "", production: "", action: "", material: "", maintenance: "", quality: "" };
    if (def.as && !(def.alone && day >= def.alone)) {
      const first = at.get(def.as);
      app.actual = first?.cells.actual ?? "";
      app.note = first?.own.note ?? "";
    }
    else if (def.made) {
      const made = def.made(from);
      app.actual = made.qty ? String(made.qty) : def.none ?? (made.qty !== null && def.papers?.(from) ? "0" : "");
      app.note = made.note ?? "";
    }
    const own = { ...app }, cells = { ...app }, today: FastField[] = [];
    for (const f of FAST_FIELD_IDS) {
      const stays = staysOn(f) ? latest(def.id, f) : null;
      if (stays) own[f] = stays.value;
      const now = typed.find((c) => c.day === day && c.row === def.id && c.field === f);
      cells[f] = now ? now.value : own[f];
      if (now) today.push(f);
    }
    at.set(def.id, { id: def.id, section: def.section, centre: def.centre, name: def.name, work: def.work, cells, own, typed: today });
  }
  return [...at.values()];
}

/** A cell as it is kept: a figure with no commas, words on one line. Null = it does not fit the cell. */
export function cleanCell(f: FastField, value: string): string | null {
  const v = value.toWellFormed().replace(/[\p{Cc}\ufffd\ufffe\uffff]+/gu, " ").replace(/\s+/g, " ").trim();
  if (!isFigure(f) || v === "") return v.length <= FAST_MAX ? v : null;
  if (/^[-–—]$/.test(v)) return "-";
  const n = v.replace(/,/g, "");
  return /^\d{1,6}(\.\d{1,2})?$/.test(n) ? String(Number(n)) : null;
}
/** A cell of figures as a number where it is one. */
export const figureOf = (v: string): number | string | null => (v === "" ? null : /^\d+(\.\d+)?$/.test(v) ? Number(v) : v);
